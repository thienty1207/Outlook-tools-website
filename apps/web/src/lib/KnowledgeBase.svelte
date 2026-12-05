<script lang="ts">
  import { BookOpen, Check, Clock3, FilePlus2, Search, ShieldCheck, X } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { SvelteURLSearchParams } from "svelte/reactivity";
  import { preferredWorkspaceLocale, preferredWorkspaceProperty } from "./workspace-preferences";

  type Role = "user" | "editor" | "admin";
  type Locale = "vi" | "en";
  type ContentType = "INFO" | "POLICY";
  type Status = "DRAFT" | "APPROVED" | "RETIRED";
  type Property = { id: string; code: string; name: string };
  type ServiceCode = { id: string; code: string; label: string; active: boolean; aliases: string[] };
  type AuditMetadata = { actorId: string | null; actorName: string | null; occurredAt: string | null; reason: string | null } | null;
  type Revision = {
    id: string;
    propertyId: string;
    topicKey: string;
    locale: Locale;
    label: string;
    contentType: ContentType;
    body: string;
    conditions: Record<string, unknown>;
    effectiveFrom: string;
    effectiveTo: string | null;
    status: Status;
    revision: number;
    aliases?: string[];
    approval?: AuditMetadata;
    retirement?: AuditMetadata;
  };
  type SearchResult = {
    targetType: "TOPIC" | "SERVICE_CODE";
    key: string;
    topicKey?: string;
    serviceCodeId?: string;
    label: string;
    revisionId: string | null;
    matchingAlias: string | null;
    matchType: "CODE" | "ALIAS" | "FUZZY";
  };
  type SearchDetail = { body: string; contentType: ContentType; conditions: Record<string, unknown>; revision: number } | null;
  type DraftFields = {
    topicKey: string;
    locale: Locale;
    label: string;
    contentType: ContentType;
    body: string;
    effectiveFrom: string;
    effectiveTo: string;
    conditionsText: string;
    aliasesVi: string;
    aliasesEn: string;
  };

  let { role, userId }: { role: Role; userId: string } = $props();
  const canEdit = $derived(role === "editor" || role === "admin");
  const isAdmin = $derived(role === "admin");

  let properties = $state<Property[]>([]);
  let propertiesLoading = $state(true);
  let selectedPropertyId = $state("");
  let selectedLocale = $state<Locale>("vi");
  let effectiveOn = $state("");
  let query = $state("");
  let results = $state<SearchResult[]>([]);
  let selectedResultId = $state("");
  let selectedResult = $state<SearchResult | null>(null);
  let selectedSearchDetail = $state<SearchDetail>(null);
  let searchLoading = $state(false);
  let searchPerformed = $state(false);

  let revisions = $state<Revision[]>([]);
  let revisionsLoading = $state(false);
  let statusFilter = $state<"ALL" | Status>("ALL");
  let serviceCodes = $state<ServiceCode[]>([]);
  let serviceCodesLoading = $state(false);
  let serviceAliasDrafts = $state<Record<string, string>>({});
  let serviceAliasBusyId = $state("");
  let selectedRevisionId = $state("");
  let draftOpen = $state(true);
  let editingRevisionId = $state("");
  let draftBusy = $state(false);
  let propertyBusy = $state(false);
  let workflowBusy = $state(false);
  let propertyCodeDraft = $state("");
  let propertyNameDraft = $state("");
  let approvalReason = $state("");
  let retirementReason = $state("");
  let kbError = $state("");
  let kbMessage = $state("");

  const emptyDraft = (): DraftFields => ({
    topicKey: "",
    locale: "vi",
    label: "",
    contentType: "INFO",
    body: "",
    effectiveFrom: "",
    effectiveTo: "",
    conditionsText: "{}",
    aliasesVi: "",
    aliasesEn: "",
  });
  let draft = $state<DraftFields>(emptyDraft());

  const selectedRevision = $derived(revisions.find((revision) => revision.id === selectedRevisionId) ?? null);
  const currentApprovedRevision = $derived(selectedRevision
    ? revisions.find((revision) => revision.topicKey === selectedRevision.topicKey && revision.status === "APPROVED") ?? null
    : null);

  onMount(() => void loadProperties());

  async function readJson<T>(response: Response): Promise<T> {
    if (!response.ok) throw new Error(response.status === 403 ? "permission" : "request");
    return await response.json() as T;
  }

  async function loadProperties() {
    propertiesLoading = true;
    kbError = "";
    try {
      const response = await fetch("/api/kb/properties", { credentials: "same-origin", headers: { accept: "application/json" } });
      const result = await readJson<{ items: Property[] }>(response);
      properties = result.items;
      selectedPropertyId = preferredWorkspaceProperty(properties, userId, selectedPropertyId);
      selectedLocale = preferredWorkspaceLocale(userId, selectedLocale);
      if (canEdit && selectedPropertyId) {
        await Promise.all([loadRevisions(), loadServiceCodes()]);
      }
    } catch {
      kbError = "Properties could not be loaded. Try again.";
    } finally {
      propertiesLoading = false;
    }
  }

  async function loadRevisions() {
    if (!canEdit || !selectedPropertyId) {
      revisions = [];
      selectedRevisionId = "";
      return;
    }
    revisionsLoading = true;
    try {
      const params = new SvelteURLSearchParams({ propertyId: selectedPropertyId, locale: selectedLocale, limit: "100" });
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      const response = await fetch(`/api/admin/kb/revisions?${params}`, { credentials: "same-origin", headers: { accept: "application/json" } });
      const result = await readJson<{ items: Revision[] }>(response);
      revisions = result.items;
      if (!revisions.some((revision) => revision.id === selectedRevisionId)) selectedRevisionId = revisions[0]?.id ?? "";
    } catch {
      kbError = "Revision history could not be loaded. Try again.";
    } finally {
      revisionsLoading = false;
    }
  }

  async function loadServiceCodes() {
    if (!canEdit || !selectedPropertyId) {
      serviceCodes = [];
      return;
    }
    serviceCodesLoading = true;
    try {
      const params = new URLSearchParams({ propertyId: selectedPropertyId, locale: selectedLocale });
      const response = await fetch(`/api/admin/kb/service-codes?${params}`, { credentials: "same-origin", headers: { accept: "application/json" } });
      const result = await readJson<{ items: ServiceCode[] }>(response);
      serviceCodes = result.items;
      for (const serviceCode of serviceCodes) {
        const key = serviceAliasKey(serviceCode.id);
        serviceAliasDrafts[key] ??= serviceCode.aliases.join("\n");
      }
    } catch {
      kbError = "Configured service codes could not be loaded. Try again.";
    } finally {
      serviceCodesLoading = false;
    }
  }

  async function changeProperty(event: Event) {
    selectedPropertyId = (event.currentTarget as HTMLSelectElement).value;
    results = [];
    selectedResult = null;
    selectedSearchDetail = null;
    searchPerformed = false;
    await Promise.all([loadRevisions(), loadServiceCodes()]);
  }

  async function changeLocale(event: Event) {
    selectedLocale = (event.currentTarget as HTMLSelectElement).value as Locale;
    await Promise.all([loadRevisions(), loadServiceCodes()]);
  }

  async function addProperty(event: SubmitEvent) {
    event.preventDefault();
    propertyBusy = true;
    kbError = "";
    kbMessage = "";
    try {
      const response = await fetch("/api/admin/kb/properties", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ code: propertyCodeDraft.trim().toUpperCase(), name: propertyNameDraft.trim() }),
      });
      const property = await readJson<Property>(response);
      propertyCodeDraft = "";
      propertyNameDraft = "";
      properties = [...properties, property].sort((left, right) => left.name.localeCompare(right.name));
      selectedPropertyId = property.id;
      kbMessage = "Property added.";
      await Promise.all([loadRevisions(), loadServiceCodes()]);
    } catch {
      kbError = "Property could not be added. Check that the code is unique and try again.";
    } finally {
      propertyBusy = false;
    }
  }

  async function searchApprovedContent(event: SubmitEvent) {
    event.preventDefault();
    searchPerformed = true;
    kbError = "";
    kbMessage = "";
    selectedResultId = "";
    selectedResult = null;
    selectedSearchDetail = null;
    if (!selectedPropertyId || !effectiveOn || !query.trim()) {
      results = [];
      return;
    }
    searchLoading = true;
    try {
      const params = new URLSearchParams({ q: query.trim(), propertyId: selectedPropertyId, locale: selectedLocale, asOf: effectiveOn, limit: "100" });
      const response = await fetch(`/api/kb/search?${params}`, { credentials: "same-origin", headers: { accept: "application/json" } });
      const result = await readJson<{ items: SearchResult[] }>(response);
      results = result.items;
    } catch {
      results = [];
      kbError = "Approved content could not be searched. Try again.";
    } finally {
      searchLoading = false;
    }
  }

  async function chooseSearchResult(result: SearchResult) {
    selectedResult = result;
    selectedResultId = `${result.targetType}:${result.key}:${result.revisionId ?? ""}`;
    selectedSearchDetail = null;
    if (result.targetType !== "TOPIC" || !result.revisionId || !selectedPropertyId || !effectiveOn) return;
    try {
      const params = new URLSearchParams({ propertyId: selectedPropertyId, locale: selectedLocale, asOf: effectiveOn, limit: "100" });
      const response = await fetch(`/api/kb/topics?${params}`, { credentials: "same-origin", headers: { accept: "application/json" } });
      const content = await readJson<{ items: Array<{ revisionId: string; body: string; contentType: ContentType; conditions: Record<string, unknown>; revision: number }> }>(response);
      const revision = content.items.find((item) => item.revisionId === result.revisionId);
      selectedSearchDetail = revision ? { body: revision.body, contentType: revision.contentType, conditions: revision.conditions, revision: revision.revision } : null;
    } catch {
      kbError = "The selected approved content could not be loaded. Try again.";
    }
  }

  function beginNewDraft() {
    editingRevisionId = "";
    draft = { ...emptyDraft(), locale: selectedLocale };
    draftOpen = true;
    kbError = "";
    kbMessage = "";
  }

  function editSelectedDraft() {
    if (!selectedRevision) return;
    editingRevisionId = selectedRevision.status === "DRAFT" ? selectedRevision.id : "";
    draft = {
      topicKey: selectedRevision.topicKey,
      locale: selectedRevision.locale,
      label: selectedRevision.label,
      contentType: selectedRevision.contentType,
      body: selectedRevision.body,
      effectiveFrom: selectedRevision.effectiveFrom,
      effectiveTo: selectedRevision.effectiveTo ?? "",
      conditionsText: JSON.stringify(selectedRevision.conditions, null, 2),
      aliasesVi: selectedRevision.locale === "vi" ? (selectedRevision.aliases ?? []).join("\n") : "",
      aliasesEn: selectedRevision.locale === "en" ? (selectedRevision.aliases ?? []).join("\n") : "",
    };
    draftOpen = true;
  }

  function aliases(lines: string): string[] {
    return lines.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  }

  function serviceAliasKey(serviceCodeId: string, locale: Locale = selectedLocale) {
    return `${serviceCodeId}:${locale}`;
  }

  async function saveDraft(event: SubmitEvent) {
    event.preventDefault();
    draftBusy = true;
    kbError = "";
    kbMessage = "";
    let conditions: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(draft.conditionsText);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("invalid-conditions");
      conditions = parsed as Record<string, unknown>;
    } catch {
      kbError = "Policy conditions must be a JSON object.";
      draftBusy = false;
      return;
    }
    try {
      const aliasesByLocale: { vi?: string[]; en?: string[] } = {};
      if (aliases(draft.aliasesVi).length) aliasesByLocale.vi = aliases(draft.aliasesVi);
      if (aliases(draft.aliasesEn).length) aliasesByLocale.en = aliases(draft.aliasesEn);
      const payload = {
        propertyId: selectedPropertyId,
        topicKey: draft.topicKey.trim(),
        locale: draft.locale,
        label: draft.label.trim(),
        contentType: draft.contentType,
        body: draft.body.trim(),
        effectiveFrom: draft.effectiveFrom,
        effectiveTo: draft.effectiveTo || null,
        conditions,
        ...(Object.keys(aliasesByLocale).length ? { aliasesByLocale } : {}),
      };
      const editing = Boolean(editingRevisionId);
      const response = await fetch(editing ? `/api/admin/kb/revisions/${encodeURIComponent(editingRevisionId)}` : "/api/admin/kb/revisions", {
        method: editing ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(editing ? Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "propertyId" && key !== "topicKey" && key !== "locale")) : payload),
      });
      const saved = await readJson<Revision>(response);
      draftOpen = false;
      editingRevisionId = "";
      selectedRevisionId = saved.id;
      selectedLocale = draft.locale;
      kbMessage = editing ? "Draft updated." : "Draft saved.";
      await loadRevisions();
      selectedRevisionId = saved.id;
    } catch {
      kbError = "Draft could not be saved. Check the required fields and try again.";
    } finally {
      draftBusy = false;
    }
  }

  async function runWorkflowAction(action: "approve" | "retire") {
    if (!selectedRevision) return;
    workflowBusy = true;
    kbError = "";
    kbMessage = "";
    const reason = action === "approve" ? approvalReason.trim() : retirementReason.trim();
    try {
      const response = await fetch(`/api/admin/kb/revisions/${encodeURIComponent(selectedRevision.id)}/${action}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ reason }),
      });
      await readJson<unknown>(response);
      approvalReason = "";
      retirementReason = "";
      kbMessage = action === "approve" ? "Revision approved." : "Revision retired.";
      await loadRevisions();
    } catch {
      kbError = action === "approve" ? "Revision could not be approved. Check its effective dates and conditions." : "Revision could not be retired. Try again.";
    } finally {
      workflowBusy = false;
    }
  }

  async function saveServiceAliases(serviceCode: ServiceCode) {
    serviceAliasBusyId = serviceCode.id;
    kbError = "";
    kbMessage = "";
    try {
      const response = await fetch(`/api/admin/kb/service-codes/${encodeURIComponent(serviceCode.id)}/aliases`, {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          locale: selectedLocale,
          aliases: aliases(serviceAliasDrafts[serviceAliasKey(serviceCode.id)] ?? ""),
        }),
      });
      await readJson<unknown>(response);
      kbMessage = "Service code aliases updated.";
      await loadServiceCodes();
    } catch {
      kbError = "Service code aliases could not be saved. Check for duplicate phrases and try again.";
    } finally {
      serviceAliasBusyId = "";
    }
  }

  function displayDate(value: string | null | undefined) {
    if (!value) return "Not recorded";
    return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
  }

  function actor(metadata: AuditMetadata) {
    return metadata?.actorName || metadata?.actorId || "Staff account";
  }
</script>

<main class="main-content kb-content">
  <div class="page-heading">
    <div>
      <p class="eyebrow">Approved property information</p>
      <h1>Knowledge Base</h1>
      <p class="page-description">Search approved information for a property, language and effective date.</p>
    </div>
    {#if canEdit && selectedPropertyId}
      <button class="button button-secondary kb-new-button" type="button" onclick={beginNewDraft}><FilePlus2 size={16} aria-hidden="true" />New revision</button>
    {/if}
  </div>

  {#if kbError}<p class="form-error" role="alert">{kbError}</p>{/if}
  {#if kbMessage}<p class="form-success" role="status" data-testid="kb-feedback">{kbMessage}</p>{/if}

  {#if isAdmin}
    <section class="panel kb-property-setup" aria-labelledby="property-setup-heading">
      <div class="panel-heading">
        <div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><ShieldCheck size={17} /></span><div><h2 id="property-setup-heading">Property setup</h2><p>Enter a real property before adding its approved information.</p></div></div>
      </div>
      <form class="kb-property-form" onsubmit={addProperty}>
        <div class="field-group"><label for="kb-property-code">Property code</label><input id="kb-property-code" bind:value={propertyCodeDraft} maxlength="40" autocomplete="off" required disabled={propertyBusy} /></div>
        <div class="field-group"><label for="kb-property-name">Property name</label><input id="kb-property-name" bind:value={propertyNameDraft} maxlength="120" autocomplete="off" required disabled={propertyBusy} /></div>
        <button class="button button-primary" type="submit" disabled={propertyBusy}>{propertyBusy ? "Adding…" : "Add property"}</button>
      </form>
    </section>
  {/if}

  <section class="panel kb-search-panel" aria-labelledby="kb-search-heading">
    <div class="panel-heading">
      <div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><BookOpen size={17} /></span><div><h2 id="kb-search-heading">Approved content lookup</h2><p>Search returns candidates for staff to select. It never applies content automatically.</p></div></div>
    </div>
    {#if propertiesLoading}
      <div class="table-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading properties…</div>
    {:else if properties.length === 0}
      <div class="kb-empty-state" role="status"><BookOpen size={21} aria-hidden="true" /><div><h3>No properties have been configured</h3><p>An administrator must add a real property before approved content can be entered.</p></div></div>
    {:else}
      <form class="kb-search-form" onsubmit={searchApprovedContent}>
        <div class="field-group"><label for="kb-property-select">Property</label><select id="kb-property-select" value={selectedPropertyId} onchange={changeProperty} required><option value="" disabled>Select a property</option>{#each properties as property (property.id)}<option value={property.id}>{property.code}</option>{/each}</select></div>
        <div class="field-group"><label for="kb-locale">Locale</label><select id="kb-locale" value={selectedLocale} onchange={changeLocale}><option value="vi">Vietnamese</option><option value="en">English</option></select></div>
        <div class="field-group"><label for="kb-effective-on">Effective on</label><input id="kb-effective-on" type="date" bind:value={effectiveOn} required /></div>
        <div class="field-group kb-query-field"><label for="kb-search-query">Search approved content</label><input id="kb-search-query" bind:value={query} maxlength="200" autocomplete="off" required placeholder="Enter a topic, code or alias" /></div>
        <button class="button button-primary kb-search-button" type="submit" disabled={searchLoading || propertiesLoading || !selectedPropertyId || !effectiveOn || !query.trim()}><Search size={15} aria-hidden="true" />{searchLoading ? "Searching…" : "Search"}</button>
      </form>
      {#if searchPerformed}
        {#if searchLoading}
          <div class="table-state" role="status"><span class="spinner" aria-hidden="true"></span>Searching approved content…</div>
        {:else if results.length === 0}
          <div class="kb-inline-empty" role="status">No approved content matched these search details.</div>
        {:else}
          <div class="kb-results-layout">
            <div class="kb-result-list" aria-label="Search candidates">
              {#each results as result (result.targetType + result.key + result.revisionId)}
                <button class="kb-result-row" class:is-selected={selectedResultId === `${result.targetType}:${result.key}:${result.revisionId ?? ""}`} type="button" onclick={() => void chooseSearchResult(result)}>
                  <span class="kb-result-type">{result.targetType === "TOPIC" ? "Property information" : "Service code"}</span>
                  <strong>{result.label}</strong>
                  <span class="kb-result-key">{result.key}{result.matchingAlias ? ` · ${result.matchingAlias}` : ""}</span>
                  <span class="kb-match-pill">{result.matchType === "FUZZY" ? "Suggested" : result.matchType === "ALIAS" ? "Alias match" : "Exact code"}</span>
                </button>
              {/each}
            </div>
            {#if selectedResult}
              <article class="kb-selected-content" aria-live="polite">
                <p class="eyebrow">Selected candidate</p>
                <h3>{selectedResult.label}</h3>
                <p class="kb-result-key">{selectedResult.key} · {selectedResult.targetType === "TOPIC" ? `Revision ${selectedSearchDetail?.revision ?? ""}` : "Service code"}</p>
                {#if selectedSearchDetail}
                  <div class="kb-content-body">{selectedSearchDetail.body}</div>
                  {#if Object.keys(selectedSearchDetail.conditions).length > 0}<p class="kb-condition-note">This content has policy conditions. Review the property context before using it.</p>{/if}
                {:else if selectedResult.targetType === "TOPIC"}
                  <p class="kb-condition-note">Loading the selected approved revision…</p>
                {:else}
                  <p class="kb-condition-note">This result identifies a configured service code. Service details are managed in their owning catalog.</p>
                {/if}
              </article>
            {/if}
          </div>
        {/if}
      {/if}
    {/if}
  </section>

  {#if canEdit && properties.length > 0}
    <section class="panel kb-management-panel" aria-labelledby="kb-management-heading">
      <div class="panel-heading">
        <div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><Clock3 size={17} /></span><div><h2 id="kb-management-heading">Revision management</h2><p>Drafts remain private until an administrator approves them.</p></div></div>
        <div class="kb-history-filters">
          <label class="visually-hidden" for="kb-revision-locale">History locale</label>
          <select id="kb-revision-locale" value={selectedLocale} onchange={changeLocale}><option value="vi">Vietnamese</option><option value="en">English</option></select>
          <label class="visually-hidden" for="kb-status-filter">Revision status</label>
          <select id="kb-status-filter" bind:value={statusFilter} onchange={() => void loadRevisions()}><option value="ALL">All statuses</option><option value="DRAFT">Draft</option><option value="APPROVED">Approved</option><option value="RETIRED">Retired</option></select>
        </div>
      </div>
      <div class="kb-management-layout">
        <div class="kb-revision-list" aria-label="Revision history">
          {#if revisionsLoading}
            <div class="table-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading revision history…</div>
          {:else if revisions.length === 0}
            <div class="kb-inline-empty" role="status">No revisions have been entered for this property and locale.</div>
          {:else}
            {#each revisions as revision (revision.id)}
              <button class="kb-revision-option" class:is-selected={selectedRevisionId === revision.id} type="button" onclick={() => { selectedRevisionId = revision.id; approvalReason = ""; retirementReason = ""; }}>
                <span class="status-pill" class:is-disabled={revision.status === "RETIRED"}>{revision.status}</span>
                <strong>{revision.label}</strong>
                <span class="kb-result-key">{revision.topicKey} · v{revision.revision}</span>
              </button>
            {/each}
          {/if}
        </div>
        <div class="kb-revision-detail">
          {#if selectedRevision}
            <div class="kb-comparison-grid">
              <article class="kb-revision-card">
                <p class="eyebrow">{selectedRevision.status === "DRAFT" ? "Draft revision" : `${selectedRevision.status} revision`}</p>
                <h3>{selectedRevision.label}</h3>
                <p class="kb-result-key">{selectedRevision.topicKey} · v{selectedRevision.revision}</p>
                <p class="kb-effective-range">Effective {displayDate(selectedRevision.effectiveFrom)}{selectedRevision.effectiveTo ? ` through ${displayDate(selectedRevision.effectiveTo)}` : " onward"}</p>
                <div class="kb-content-body">{selectedRevision.body}</div>
                {#if selectedRevision.approval}<p class="kb-audit-note"><strong>Approved by {actor(selectedRevision.approval)}</strong><br />{displayDate(selectedRevision.approval.occurredAt)} · {selectedRevision.approval.reason}</p>{/if}
                {#if selectedRevision.retirement}<p class="kb-audit-note"><strong>Retired by {actor(selectedRevision.retirement)}</strong><br />{displayDate(selectedRevision.retirement.occurredAt)} · {selectedRevision.retirement.reason}</p>{/if}
              </article>
              <article class="kb-revision-card kb-current-card">
                <p class="eyebrow">Latest approved revision</p>
                {#if currentApprovedRevision}
                  <h3>{currentApprovedRevision.label}</h3>
                  <p class="kb-result-key">{currentApprovedRevision.topicKey} · v{currentApprovedRevision.revision}</p>
                  <div class="kb-content-body">{currentApprovedRevision.body}</div>
                  {#if currentApprovedRevision.approval}<p class="kb-audit-note"><strong>Approved by {actor(currentApprovedRevision.approval)}</strong><br />{displayDate(currentApprovedRevision.approval.occurredAt)} · {currentApprovedRevision.approval.reason}</p>{/if}
                {:else}
                  <p class="kb-inline-empty">There is no approved revision for this topic yet.</p>
                {/if}
              </article>
            </div>
            <div class="kb-revision-actions">
              {#if selectedRevision.status === "DRAFT"}
                <button class="button button-secondary" type="button" onclick={editSelectedDraft}>Edit draft</button>
                {#if isAdmin}
                  <form class="kb-reason-form" onsubmit={(event) => { event.preventDefault(); void runWorkflowAction("approve"); }}>
                    <label for="kb-approval-reason">Reason for approval</label>
                    <input id="kb-approval-reason" bind:value={approvalReason} minlength="3" maxlength="500" required placeholder="Record why this content is approved" />
                    <button class="button button-primary" type="submit" disabled={workflowBusy || approvalReason.trim().length < 3}><Check size={15} aria-hidden="true" />{workflowBusy ? "Saving…" : "Approve revision"}</button>
                  </form>
                {/if}
              {:else if selectedRevision.status === "APPROVED"}
                {#if canEdit}<button class="button button-secondary" type="button" onclick={editSelectedDraft}><FilePlus2 size={15} aria-hidden="true" />Create a draft from this revision</button>{/if}
                {#if isAdmin}
                  <form class="kb-reason-form" onsubmit={(event) => { event.preventDefault(); void runWorkflowAction("retire"); }}>
                    <label for="kb-retirement-reason">Reason for retirement</label>
                    <input id="kb-retirement-reason" bind:value={retirementReason} minlength="3" maxlength="500" required placeholder="Record why this content is retired" />
                    <button class="button button-secondary" type="submit" disabled={workflowBusy || retirementReason.trim().length < 3}><X size={15} aria-hidden="true" />{workflowBusy ? "Saving…" : "Retire revision"}</button>
                  </form>
                {/if}
              {/if}
            </div>
          {:else}
            <div class="kb-empty-state" role="status"><Clock3 size={20} aria-hidden="true" /><div><h3>Select a revision</h3><p>Review the current approved version and its draft before making changes.</p></div></div>
          {/if}
        </div>
      </div>
      {#if draftOpen}
        <form class="kb-draft-form" onsubmit={saveDraft}>
          <div class="kb-form-heading"><div><p class="eyebrow">{editingRevisionId ? "Draft update" : "Content management"}</p><h3>{editingRevisionId ? "Edit draft" : "New content revision"}</h3></div><button class="button button-secondary" type="button" onclick={() => { draftOpen = false; editingRevisionId = ""; }} aria-label="Close revision form">Close</button></div>
          <div class="kb-draft-fields">
            <div class="field-group"><label for="kb-topic-key">Topic key</label><input id="kb-topic-key" bind:value={draft.topicKey} maxlength="120" required disabled={draftBusy || Boolean(editingRevisionId)} /></div>
            <div class="field-group"><label for="kb-revision-locale-input">Revision locale</label><select id="kb-revision-locale-input" bind:value={draft.locale} disabled={draftBusy || Boolean(editingRevisionId)}><option value="vi">Vietnamese</option><option value="en">English</option></select></div>
            <div class="field-group"><label for="kb-content-label">Content label</label><input id="kb-content-label" bind:value={draft.label} maxlength="160" required disabled={draftBusy} /></div>
            <div class="field-group"><label for="kb-content-type">Content type</label><select id="kb-content-type" bind:value={draft.contentType} disabled={draftBusy}><option value="INFO">Information</option><option value="POLICY">Policy</option></select></div>
            <div class="field-group kb-wide-field"><label for="kb-content-body">Content body</label><textarea id="kb-content-body" bind:value={draft.body} maxlength="20000" rows="5" required disabled={draftBusy}></textarea></div>
            <div class="field-group"><label for="kb-effective-from">Effective from</label><input id="kb-effective-from" type="date" bind:value={draft.effectiveFrom} required disabled={draftBusy} /></div>
            <div class="field-group"><label for="kb-effective-to">Effective to (optional)</label><input id="kb-effective-to" type="date" bind:value={draft.effectiveTo} disabled={draftBusy} /></div>
            <div class="field-group kb-wide-field"><label for="kb-policy-conditions">Policy conditions (JSON)</label><textarea id="kb-policy-conditions" bind:value={draft.conditionsText} rows="3" spellcheck="false" disabled={draftBusy}></textarea><span class="field-hint">Use only the documented declarative fields. No expressions or executable code.</span></div>
            <div class="field-group"><label for="kb-aliases-vi">Vietnamese aliases</label><textarea id="kb-aliases-vi" bind:value={draft.aliasesVi} rows="3" disabled={draftBusy}></textarea><span class="field-hint">One approved search phrase per line.</span></div>
            <div class="field-group"><label for="kb-aliases-en">English aliases</label><textarea id="kb-aliases-en" bind:value={draft.aliasesEn} rows="3" disabled={draftBusy}></textarea><span class="field-hint">One approved search phrase per line.</span></div>
          </div>
          <div class="kb-form-actions"><button class="button button-primary" type="submit" disabled={draftBusy || !selectedPropertyId || !draft.effectiveFrom}>{draftBusy ? "Saving…" : editingRevisionId ? "Save draft" : "Save draft"}</button><button class="button button-secondary" type="button" onclick={beginNewDraft} disabled={draftBusy}>Clear form</button></div>
        </form>
      {/if}
      <section class="kb-service-alias-section" aria-labelledby="kb-service-alias-heading">
        <div class="kb-form-heading"><div><p class="eyebrow">Existing service catalog</p><h3 id="kb-service-alias-heading">Service-code aliases</h3></div></div>
        {#if serviceCodesLoading}
          <div class="table-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading configured service codes…</div>
        {:else if serviceCodes.length === 0}
          <div class="kb-inline-empty" role="status">No service codes are configured for this property. The canonical service catalog is managed in its owning phase.</div>
        {:else}
          <div class="kb-service-code-list">
            {#each serviceCodes as serviceCode (serviceCode.id)}
              <form class="kb-service-code-row" onsubmit={(event) => { event.preventDefault(); void saveServiceAliases(serviceCode); }}>
                <div class="kb-service-code-heading"><strong>{serviceCode.code}</strong><span>{serviceCode.label}</span></div>
                <div class="field-group"><label for={`service-aliases-${serviceCode.id}`}>{selectedLocale === "vi" ? `Vietnamese aliases for ${serviceCode.code}` : `English aliases for ${serviceCode.code}`}</label><textarea id={`service-aliases-${serviceCode.id}`} rows="2" value={serviceAliasDrafts[serviceAliasKey(serviceCode.id)] ?? ""} oninput={(event) => serviceAliasDrafts[serviceAliasKey(serviceCode.id)] = (event.currentTarget as HTMLTextAreaElement).value} disabled={serviceAliasBusyId === serviceCode.id}></textarea><span class="field-hint">One approved search phrase per line.</span></div>
                <button class="button button-secondary" type="submit" disabled={serviceAliasBusyId === serviceCode.id}>{serviceAliasBusyId === serviceCode.id ? "Saving…" : "Save aliases"}</button>
              </form>
            {/each}
          </div>
        {/if}
      </section>
    </section>
  {/if}

  <footer class="kb-footer-note">Only approved content effective for the selected date appears in search results.</footer>
</main>
