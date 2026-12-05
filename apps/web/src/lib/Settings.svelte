<script lang="ts">
  import { Check, CircleAlert, Download, FileText, RefreshCw, ShieldCheck, Upload } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { readWorkspacePreferences, saveWorkspacePreferences, type WorkspacePreferences } from "./workspace-preferences";

  type Role = "user" | "editor" | "admin";
  type Counts = {
    properties: number;
    rooms: number;
    services: number;
    topics: number;
    contentRevisions: number;
    serviceRates: number;
    templates: number;
  };
  type Issue = { path: string; code: string; message: string };
  type Preview = { valid: boolean; counts: Counts; issues: Issue[]; duplicate?: boolean; batchId?: string };
  type Property = { id: string; code: string; name: string };
  type AuditItem = { id: string; actorId: string | null; action: string; entityType: string; occurredAt: string; outcome: string };

  let { role, userId }: { role: Role; userId: string } = $props();
  const isAdmin = $derived(role === "admin");
  let properties = $state<Property[]>([]);
  let propertiesLoading = $state(true);
  let preferenceError = $state("");
  let preferenceMessage = $state("");
  let preferredPropertyId = $state("");
  let preferredLocale = $state<"vi" | "en">("vi");
  let auditItems = $state<AuditItem[]>([]);
  let auditLoading = $state(false);
  let auditError = $state("");
  let fileName = $state("");
  let importText = $state("");
  let preview = $state<Preview | null>(null);
  let confirmed = $state(false);
  let busy = $state<"export" | "validate" | "apply" | "">("");
  let error = $state("");
  let message = $state("");

  onMount(() => {
    void loadPreferences();
    if (isAdmin) void loadAudit();
  });

  async function loadPreferences() {
    propertiesLoading = true;
    preferenceError = "";
    try {
      const response = await fetch("/api/kb/properties", {
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error("properties-unavailable");
      const result = await response.json() as { items: Property[] };
      properties = result.items;
      const saved = readWorkspacePreferences(userId);
      if (saved) {
        preferredPropertyId = properties.some((property) => property.id === saved.propertyId) ? saved.propertyId : "";
        preferredLocale = saved.locale;
      }
    } catch {
      preferenceError = "Property choices could not be loaded. Your saved preference has not been changed.";
    } finally {
      propertiesLoading = false;
    }
  }

  function savePreferences() {
    try {
      const propertyId = properties.some((property) => property.id === preferredPropertyId) ? preferredPropertyId : "";
      const preferences: WorkspacePreferences = { version: 1, propertyId, locale: preferredLocale };
      saveWorkspacePreferences(userId, preferences);
      preferredPropertyId = propertyId;
      preferenceError = "";
      preferenceMessage = "Workspace preferences saved on this device.";
    } catch {
      preferenceError = "Workspace preferences could not be saved in this browser.";
      preferenceMessage = "";
    }
  }

  async function loadAudit() {
    auditLoading = true;
    auditError = "";
    try {
      const response = await fetch("/api/admin/audit?limit=50", {
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error("audit-unavailable");
      const result = await response.json() as { items: AuditItem[] };
      auditItems = result.items;
    } catch {
      auditError = "Transfer audit could not be loaded.";
    } finally {
      auditLoading = false;
    }
  }

  async function exportSettings() {
    busy = "export";
    error = "";
    message = "";
    try {
      const response = await fetch("/api/admin/export", {
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error("export-failed");
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "brt-settings-v1.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
      await loadAudit();
      message = "Settings export downloaded. Store the file only in an approved location.";
    } catch {
      error = "Settings could not be exported. Try again or ask an administrator to check service availability.";
    } finally {
      busy = "";
    }
  }

  async function selectImportFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    error = "";
    message = "";
    preview = null;
    confirmed = false;
    importText = "";
    fileName = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      error = "Choose a settings file smaller than 5 MiB.";
      input.value = "";
      return;
    }
    if (!file.name.toLowerCase().endsWith(".json")) {
      error = "Choose a versioned BRT JSON settings file.";
      input.value = "";
      return;
    }
    try {
      importText = await file.text();
      fileName = file.name;
    } catch {
      error = "The selected settings file could not be read.";
      input.value = "";
    }
  }

  async function validateImport() {
    if (!importText) return;
    busy = "validate";
    error = "";
    message = "";
    confirmed = false;
    try {
      const response = await fetch("/api/admin/import/validate", {
        method: "POST",
        credentials: "same-origin",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ payload: JSON.parse(importText) }),
      });
      if (!response.ok) {
        preview = null;
        throw new Error("validation-failed");
      }
      preview = await response.json() as Preview;
      if (preview.valid) message = "Dry run complete. No database records were changed.";
    } catch {
      preview = null;
      error = "This file is not a valid supported settings export. No data was changed.";
    } finally {
      busy = "";
    }
  }

  async function applyImport() {
    if (!preview?.valid || !confirmed || !importText) return;
    busy = "apply";
    error = "";
    message = "";
    try {
      const response = await fetch("/api/admin/import/apply", {
        method: "POST",
        credentials: "same-origin",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ payload: JSON.parse(importText), confirm: true }),
      });
      const result = await response.json() as Preview;
      if (!response.ok || !result.valid) {
        preview = result;
        confirmed = false;
        error = "The import could not be applied because the settings changed or conflict with current records. Validate again.";
        return;
      }
      message = result.duplicate
        ? "This settings export was already imported. No duplicate records were created."
        : "Import complete. Revisioned content, rates, and templates are drafts for review.";
      clearImport();
      await loadAudit();
    } catch {
      error = "The import did not complete. Validate the settings again before retrying.";
    } finally {
      busy = "";
    }
  }

  function clearImport() {
    importText = "";
    fileName = "";
    preview = null;
    confirmed = false;
    const input = document.getElementById("settings-import-file") as HTMLInputElement | null;
    if (input) input.value = "";
  }
</script>

<main id="workspace" class="main-content">
  <div class="page-heading">
    <div>
      <p class="eyebrow">Workspace configuration</p>
      <h1>Settings</h1>
      <p class="page-description">Choose your workspace defaults and manage approved configuration transfers.</p>
    </div>
  </div>

  {#if preferenceError}<p class="form-error" role="alert"><CircleAlert size={16} aria-hidden="true" />{preferenceError}</p>{/if}
  {#if preferenceMessage}<p class="form-success" role="status"><Check size={16} aria-hidden="true" />{preferenceMessage}</p>{/if}
  {#if error}<p class="form-error" role="alert"><CircleAlert size={16} aria-hidden="true" />{error}</p>{/if}
  {#if message}<p class="form-success" role="status"><Check size={16} aria-hidden="true" />{message}</p>{/if}

  <section class="panel settings-preferences-panel" aria-labelledby="settings-preferences-heading">
    <div class="panel-heading">
      <div class="panel-title-group">
        <span class="panel-icon" aria-hidden="true"><ShieldCheck size={17} strokeWidth={1.8} /></span>
        <div><h2 id="settings-preferences-heading">Workspace preferences</h2><p>Property and language defaults are saved on this device. No guest or account data is stored with them.</p></div>
      </div>
    </div>
    <div class="settings-preferences-body">
      <div class="settings-preference-field">
        <label for="settings-default-property">Preferred property</label>
        <select id="settings-default-property" bind:value={preferredPropertyId} disabled={propertiesLoading || properties.length === 0}>
          <option value="">No default property</option>
          {#each properties as property (property.id)}<option value={property.id}>{property.code} — {property.name}</option>{/each}
        </select>
        {#if !propertiesLoading && properties.length === 0}<p>No approved property is configured yet.</p>{/if}
      </div>
      <div class="settings-preference-field">
        <label for="settings-default-language">Preferred language</label>
        <select id="settings-default-language" bind:value={preferredLocale}>
          <option value="vi">Tiếng Việt</option>
          <option value="en">English</option>
        </select>
      </div>
      <button class="button button-secondary" type="button" onclick={savePreferences}>Save preferences</button>
    </div>
  </section>

  {#if !isAdmin}
    <section class="panel panel-empty-state" role="status" aria-label="Administrator access required">
      <span class="empty-state-icon" aria-hidden="true"><ShieldCheck size={20} strokeWidth={1.7} /></span>
      <h2>Administrator access required</h2>
      <p>Settings export, import, and audit are restricted to administrators.</p>
    </section>
  {:else}
    <div class="settings-transfer-grid">
      <section class="panel settings-transfer-panel" aria-labelledby="settings-export-heading">
        <div class="panel-heading">
          <div class="panel-title-group">
            <span class="panel-icon" aria-hidden="true"><Download size={17} strokeWidth={1.8} /></span>
            <div><h2 id="settings-export-heading">Export configuration</h2><p>Download approved rooms, services, policies, rates, aliases, and templates.</p></div>
          </div>
        </div>
        <div class="panel-empty-state settings-empty-state" role="status" aria-label="Configuration state">
          <span class="empty-state-icon" aria-hidden="true"><FileText size={20} strokeWidth={1.7} /></span>
          <h3>Production data stays owner approved</h3>
          <p>Empty or unconfigured sections remain empty. Payment profiles, signatures, accounts, and audit history are excluded.</p>
          <button class="button button-primary" type="button" onclick={() => void exportSettings()} disabled={busy !== ""}>
            <Download size={15} aria-hidden="true" />{busy === "export" ? "Preparing export…" : "Export settings"}
          </button>
        </div>
      </section>

      <section class="panel settings-transfer-panel" aria-labelledby="settings-import-heading">
        <div class="panel-heading">
          <div class="panel-title-group">
            <span class="panel-icon" aria-hidden="true"><Upload size={17} strokeWidth={1.8} /></span>
            <div><h2 id="settings-import-heading">Import settings</h2><p>Validate the file first. Import never overwrites existing records or carries approval state.</p></div>
          </div>
        </div>
        <div class="settings-import-body">
          <label for="settings-import-file">Versioned BRT settings JSON</label>
          <input id="settings-import-file" type="file" accept=".json,application/json" onchange={(event) => void selectImportFile(event)} disabled={busy !== ""} />
          {#if fileName}<p class="settings-file-name" aria-live="polite">Selected: {fileName}</p>{/if}
          <div class="settings-actions">
            <button class="button button-secondary" type="button" onclick={() => void validateImport()} disabled={!importText || busy !== ""}>
              <RefreshCw size={15} aria-hidden="true" />{busy === "validate" ? "Validating…" : "Validate import"}
            </button>
            <button class="button button-secondary" type="button" onclick={clearImport} disabled={busy !== "" || (!importText && !preview)}>Clear file</button>
          </div>

          {#if preview}
            <div class="settings-preview" role="status" aria-label="Import preview">
              <h3>{preview.valid ? "Dry run passed" : "Import needs attention"}</h3>
              <dl class="settings-counts">
                {#each Object.entries({ Properties: preview.counts?.properties ?? 0, Rooms: preview.counts?.rooms ?? 0, Services: preview.counts?.services ?? 0, Topics: preview.counts?.topics ?? 0, "Content revisions": preview.counts?.contentRevisions ?? 0, Rates: preview.counts?.serviceRates ?? 0, Templates: preview.counts?.templates ?? 0 }) as [label, count] (label)}
                  <div><dt>{label}</dt><dd>{count}</dd></div>
                {/each}
              </dl>
              {#if preview.issues?.length}
                <ul class="settings-issues">
                  {#each preview.issues as issue (issue.path)}<li><strong>{issue.code}</strong> — {issue.message}</li>{/each}
                </ul>
              {/if}
              {#if preview.valid}
                <label class="settings-confirm"><input type="checkbox" bind:checked={confirmed} disabled={busy !== ""} />I reviewed these counts and explicitly confirm this import.</label>
                <button class="button button-primary" type="button" onclick={() => void applyImport()} disabled={!confirmed || busy !== ""}>
                  <Upload size={15} aria-hidden="true" />{busy === "apply" ? "Applying import…" : "Apply as drafts"}
                </button>
              {/if}
            </div>
          {/if}
          <p class="settings-notice">The import is revalidated in a database transaction. Revisioned content, service rates, and templates are stored as drafts. Test fixtures belong only in isolated test environments.</p>
        </div>
      </section>

      <section class="panel settings-transfer-panel settings-audit-panel" aria-labelledby="settings-audit-heading">
        <div class="panel-heading">
          <div class="panel-title-group">
            <span class="panel-icon" aria-hidden="true"><FileText size={17} strokeWidth={1.8} /></span>
            <div><h2 id="settings-audit-heading">Administrator audit</h2><p>Review configuration approvals, account changes, and settings transfers.</p></div>
          </div>
        </div>
        <div class="settings-audit-body">
          <p class="settings-audit-note">Audit entries show actor and event metadata only. Payloads, guest content, and configuration values are excluded.</p>
          {#if auditError}<p class="form-error" role="alert">{auditError}</p>
          {:else if auditLoading}<p class="settings-audit-empty" role="status">Loading administrator audit…</p>
          {:else if auditItems.length === 0}<p class="settings-audit-empty" role="status">No administrator changes have been recorded.</p>
          {:else}
            <div class="settings-audit-table-wrap">
              <table aria-label="Administrator audit">
                <thead><tr><th scope="col">Event</th><th scope="col">Actor ID</th><th scope="col">Outcome</th><th scope="col">Time</th></tr></thead>
                <tbody>
                  {#each auditItems as item (item.id)}
                    <tr><td>{item.action}</td><td>{item.actorId ?? "System"}</td><td>{item.outcome}</td><td><time datetime={item.occurredAt}>{new Date(item.occurredAt).toLocaleString()}</time></td></tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      </section>
    </div>
  {/if}
</main>
