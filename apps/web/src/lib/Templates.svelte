<script lang="ts">
  import { onMount } from "svelte";
  import { parsePaymentProfileDetailsInput } from "./payment-details";
  import { preferredWorkspaceLocale, preferredWorkspaceProperty } from "./workspace-preferences";

  type Role = "user" | "editor" | "admin";
  type Locale = "vi" | "en";
  type Kind = "EMAIL" | "CFM";
  type Variant = "RESORT" | "VILLA";
  type Status = "DRAFT" | "APPROVED" | "RETIRED";
  type Property = { id: string; code: string; name: string };
  type TemplateRevision = {
    id: string;
    propertyId: string | null;
    kind: Kind;
    locale: Locale;
    variant: Variant | null;
    revision: number;
    status: Status;
    subjectTemplate: string;
    bodyTemplate: string;
    requiredFields: string[];
  };
  type PaymentProfile = {
    id: string;
    propertyId: string;
    locale: Locale;
    revision: number;
    details: Record<string, string>;
    status: Status;
    effectiveFrom: string;
    effectiveTo: string | null;
  };
  type Signature = { displayName: string; title: string; phone: string | null; email: string | null; body: string };
  type PropertyResponse = { items: Property[] };
  type TemplateResponse = { items: TemplateRevision[] };
  type RenderResponse = {
    subject: string;
    html: string;
    text: string;
    ready: boolean;
    missingFields: string[];
    requiredMissingFields: string[];
    revisions: { template: { id: string; revision: number }; paymentProfile: { id: string; revision: number } | null };
  };

  let { role, userId }: { role: Role; userId: string } = $props();
  const isAdmin = $derived(role === "admin");
  let properties = $state<Property[]>([]);
  let propertyId = $state("");
  let locale = $state<Locale>("vi");
  let kind = $state<Kind>("EMAIL");
  let variant = $state<Variant>("RESORT");
  let asOf = $state(new Date().toISOString().slice(0, 10));
  let loading = $state(true);
  let busy = $state(false);
  let error = $state("");
  let message = $state("");
  let approvedTemplate = $state<TemplateRevision | null>(null);
  let revisions = $state<TemplateRevision[]>([]);
  let paymentProfiles = $state<PaymentProfile[]>([]);
  let renderResult = $state<RenderResponse | null>(null);
  let guestName = $state("");
  let confirmationNo = $state("");
  let checkIn = $state("");
  let checkOut = $state("");
  let totalAmountManual = $state("");
  let signature = $state<Signature>({ displayName: "", title: "", phone: null, email: null, body: "" });
  let signatureExists = $state(false);
  let signatureBusy = $state(false);
  let templateDraftId = $state("");
  let subjectTemplate = $state("");
  let bodyTemplate = $state("");
  let requiredFieldsText = $state("");
  let approvalReason = $state("");
  let paymentDraftId = $state("");
  let paymentDetailsText = $state("");
  let paymentEffectiveFrom = $state("");
  let paymentEffectiveTo = $state("");
  let paymentReason = $state("");

  const currentTemplateScope = () => ({ propertyId, kind, locale, ...(kind === "CFM" ? { variant } : {}) });

  onMount(() => {
    void loadInitial();
  });

  async function json<T>(response: Response): Promise<T> {
    if (!response.ok) throw new Error(response.status === 403 ? "permission" : response.status === 404 ? "unconfigured" : "request");
    return await response.json() as T;
  }

  function templateUrl(path: string) {
    return `/api/admin/templates${path}`;
  }

  function paymentUrl(path = "") {
    return `/api/admin/payment-profiles${path}`;
  }

  function optionalMissingFields() {
    const result = renderResult;
    return result
      ? result.missingFields.filter((field) => !result.requiredMissingFields.includes(field))
      : [];
  }

  function scopeParams() {
    const params = new URLSearchParams(currentTemplateScope() as Record<string, string>);
    return params;
  }

  function managementParams() {
    return new URLSearchParams(currentTemplateScope() as Record<string, string>);
  }

  async function loadInitial() {
    loading = true;
    error = "";
    try {
      const [propertyResult, signatureResult] = await Promise.all([
        fetch("/api/kb/properties", { credentials: "same-origin" }).then((response) => json<PropertyResponse>(response)),
        fetch("/api/me/signature", { credentials: "same-origin" }).then((response) => json<{ item: Signature | null }>(response)),
      ]);
      properties = propertyResult.items;
      propertyId = preferredWorkspaceProperty(properties, userId, properties[0]?.id ?? "");
      locale = preferredWorkspaceLocale(userId, locale);
      if (signatureResult.item) {
        signature = { ...signatureResult.item };
        signatureExists = true;
      }
      if (propertyId) await loadScope();
    } catch {
      error = "Templates could not be loaded. Check your access and try again.";
    } finally {
      loading = false;
    }
  }

  async function loadScope() {
    if (!propertyId) return;
    loading = true;
    error = "";
    renderResult = null;
    try {
      const response = await fetch(`/api/templates?${scopeParams()}`, { credentials: "same-origin" });
      const result = await json<{ item: TemplateRevision | null; configured: boolean }>(response);
      approvedTemplate = result.item;
      if (isAdmin) {
        const [templateResult, paymentResult] = await Promise.all([
          fetch(`${templateUrl(`?${managementParams()}`)}`, { credentials: "same-origin" }).then((r) => json<TemplateResponse>(r)),
          fetch(`${paymentUrl(`?${new URLSearchParams({ propertyId, locale })}`)}`, { credentials: "same-origin" }).then((r) => json<{ items: PaymentProfile[] }>(r)),
        ]);
        revisions = templateResult.items;
        paymentProfiles = paymentResult.items;
      }
    } catch (cause) {
      if (cause instanceof Error && cause.message === "unconfigured") approvedTemplate = null;
      else error = "The selected template or revision history could not be loaded.";
    } finally {
      loading = false;
    }
  }

  async function changeScope() {
    await loadScope();
  }

  async function render() {
    if (!propertyId) return;
    busy = true;
    error = "";
    message = "";
    try {
      const response = await fetch("/api/templates/render", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          ...currentTemplateScope(),
          asOf,
          ...(guestName.trim() ? { guestName: guestName.trim() } : {}),
          ...(confirmationNo.trim() ? { confirmationNo: confirmationNo.trim() } : {}),
          ...(checkIn && checkOut ? { checkIn, checkOut } : {}),
          ...(totalAmountManual ? { totalAmountManual } : {}),
        }),
      });
      renderResult = await json<RenderResponse>(response);
      if (!renderResult.ready) message = `Required fields are missing: ${renderResult.requiredMissingFields.join(", ")}`;
    } catch (cause) {
      if (cause instanceof Error && cause.message === "unconfigured") message = "No approved template is configured for this property, language and variant.";
      else error = "Preview could not be rendered. Check the selected dates and try again.";
      renderResult = null;
    } finally {
      busy = false;
    }
  }

  async function saveSignature(event: SubmitEvent) {
    event.preventDefault();
    signatureBusy = true;
    error = "";
    message = "";
    try {
      const response = await fetch("/api/me/signature", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(signature),
      });
      const result = await json<{ item: Signature }>(response);
      signature = result.item;
      signatureExists = true;
      message = "Your signature was saved.";
    } catch {
      error = "Your signature could not be saved. Review the fields and try again.";
    } finally {
      signatureBusy = false;
    }
  }

  function resetTemplateDraft() {
    templateDraftId = "";
    subjectTemplate = "";
    bodyTemplate = "";
    requiredFieldsText = "";
  }

  function editTemplate(item: TemplateRevision) {
    if (item.status !== "DRAFT") return;
    templateDraftId = item.id;
    subjectTemplate = item.subjectTemplate;
    bodyTemplate = item.bodyTemplate;
    requiredFieldsText = item.requiredFields.join(", ");
  }

  async function saveTemplate(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = "";
    message = "";
    const payload = {
      ...currentTemplateScope(),
      subjectTemplate,
      bodyTemplate,
      requiredFields: requiredFieldsText.split(",").map((field) => field.trim()).filter(Boolean),
    };
    try {
      const response = await fetch(templateDraftId ? templateUrl(`/${templateDraftId}`) : templateUrl(""), {
        method: templateDraftId ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(templateDraftId ? { subjectTemplate, bodyTemplate, requiredFields: payload.requiredFields } : payload),
      });
      await json(response);
      resetTemplateDraft();
      message = "Template draft saved.";
      await loadScope();
    } catch {
      error = "Template draft could not be saved. Confirm the placeholders and try again.";
    } finally {
      busy = false;
    }
  }

  async function templateAction(item: TemplateRevision, action: "approve" | "retire") {
    if (action !== "approve" && action !== "retire") return;
    const reason = approvalReason.trim();
    if (!reason) {
      error = "Enter an approval or retirement reason.";
      return;
    }
    busy = true;
    error = "";
    try {
      const response = await fetch(templateUrl(`/${item.id}/${action}`), {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ reason }),
      });
      await json(response);
      approvalReason = "";
      message = action === "approve" ? "Template revision approved." : "Template revision retired.";
      await loadScope();
    } catch {
      error = `Template revision could not be ${action}d. Check for an existing approved revision.`;
    } finally {
      busy = false;
    }
  }

  function editPayment(item: PaymentProfile) {
    if (item.status !== "DRAFT") return;
    paymentDraftId = item.id;
    paymentDetailsText = JSON.stringify(item.details, null, 2);
    paymentEffectiveFrom = item.effectiveFrom;
    paymentEffectiveTo = item.effectiveTo ?? "";
  }

  async function savePaymentProfile(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    error = "";
    message = "";
    let details: Record<string, string>;
    try {
      const parsed = parsePaymentProfileDetailsInput(paymentDetailsText);
      if (!parsed) throw new Error("invalid");
      details = parsed;
    } catch {
      busy = false;
      error = "Enter valid JSON containing only the owner-approved payment fields.";
      return;
    }
    const reason = paymentReason.trim();
    if (!reason) {
      busy = false;
      error = "Enter a reason for this payment-profile change.";
      return;
    }
    try {
      const response = await fetch(paymentUrl(paymentDraftId ? `/${paymentDraftId}` : ""), {
        method: paymentDraftId ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(paymentDraftId
          ? { details, effectiveFrom: paymentEffectiveFrom, effectiveTo: paymentEffectiveTo || null, reason }
          : { propertyId, locale, details, effectiveFrom: paymentEffectiveFrom, effectiveTo: paymentEffectiveTo || null, reason }),
      });
      await json(response);
      paymentDraftId = "";
      paymentDetailsText = "";
      paymentReason = "";
      message = "Payment profile draft saved.";
      await loadScope();
    } catch {
      error = "Payment profile could not be saved. Check the dates and required values.";
    } finally {
      busy = false;
    }
  }

  async function paymentAction(item: PaymentProfile, action: "approve" | "retire") {
    const reason = paymentReason.trim();
    if (!reason) {
      error = "Enter a reason for this payment-profile change.";
      return;
    }
    busy = true;
    error = "";
    try {
      const response = await fetch(paymentUrl(`/${item.id}/${action}`), {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ reason }),
      });
      await json(response);
      paymentReason = "";
      message = action === "approve" ? "Payment profile approved." : "Payment profile retired.";
      await loadScope();
    } catch {
      error = "Payment profile could not be changed. Check for an overlapping approved period.";
    } finally {
      busy = false;
    }
  }
</script>

<main class="main-content templates-content">
  <div class="page-heading">
    <div>
      <p class="eyebrow">Correspondence</p>
      <h1>Templates</h1>
      <p class="page-description">Preview only approved content for the selected property, language and CFM variant.</p>
    </div>
  </div>

  {#if error}<p class="form-error" role="alert">{error}</p>{/if}
  {#if message}<p class="form-success" role="status">{message}</p>{/if}

  <section class="panel templates-scope" aria-labelledby="template-scope-title">
    <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true">T</span><div><h2 id="template-scope-title">Preview selection</h2><p>All selection and guest values stay in this page until you close it.</p></div></div></div>
    {#if loading && properties.length === 0}
      <div class="table-state" role="status">Loading configured properties…</div>
    {:else if properties.length === 0}
      <div class="panel-empty-state" role="status"><h3>No properties are configured</h3><p>Add a property in Knowledge Base before configuring templates.</p></div>
    {:else}
      <form class="templates-grid" onsubmit={(event) => { event.preventDefault(); void render(); }}>
        <div class="field-group"><label for="template-property">Property</label><select id="template-property" bind:value={propertyId} onchange={() => void changeScope()}><option value="">Choose a property</option>{#each properties as property (property.id)}<option value={property.id}>{property.name} · {property.code}</option>{/each}</select></div>
        <div class="field-group"><label for="template-kind">Correspondence</label><select id="template-kind" bind:value={kind} onchange={() => void changeScope()}><option value="EMAIL">Email</option><option value="CFM">CFM</option></select></div>
        {#if kind === "CFM"}<div class="field-group"><label for="template-variant">CFM variant</label><select id="template-variant" bind:value={variant} onchange={() => void changeScope()}><option value="RESORT">Resort</option><option value="VILLA">Villa</option></select></div>{/if}
        <div class="field-group"><label for="template-locale">Language</label><select id="template-locale" bind:value={locale} onchange={() => void changeScope()}><option value="vi">Vietnamese</option><option value="en">English</option></select></div>
        <div class="field-group"><label for="template-as-of">Template effective on</label><input id="template-as-of" type="date" bind:value={asOf} onchange={() => void changeScope()} required /></div>
        <div class="field-group"><label for="guest-name">Guest name</label><input id="guest-name" bind:value={guestName} maxlength="200" autocomplete="off" /></div>
        <div class="field-group"><label for="confirmation-no">Confirmation number</label><input id="confirmation-no" bind:value={confirmationNo} maxlength="120" autocomplete="off" /></div>
        <div class="field-group"><label for="check-in">Check-in</label><input id="check-in" type="date" bind:value={checkIn} /></div>
        <div class="field-group"><label for="check-out">Check-out</label><input id="check-out" type="date" bind:value={checkOut} /></div>
        <div class="field-group"><label for="total-amount">Total amount (manual entry)</label><input id="total-amount" inputmode="numeric" bind:value={totalAmountManual} maxlength="13" autocomplete="off" /><span class="field-hint">No totals or charges are calculated.</span></div>
        <div class="templates-actions"><button class="button button-primary" type="submit" disabled={busy || loading || !propertyId}>{busy ? "Rendering…" : "Render preview"}</button><span class="state-hint">{approvedTemplate ? `Approved revision ${approvedTemplate.revision}` : "No approved template configured"}</span></div>
      </form>
    {/if}
  </section>

  <section class="panel preview-panel templates-preview" aria-labelledby="render-preview-title">
    <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true">P</span><div><h2 id="render-preview-title">Rendered preview</h2><p>Preview stays transient and is never saved as a guest document.</p></div></div></div>
    {#if renderResult}
      <div class="preview-subject"><strong>Subject</strong><span>{renderResult.subject || "No subject"}</span></div>
      {#if renderResult.requiredMissingFields.length > 0}<p class="form-error" role="status">Required fields missing: {renderResult.requiredMissingFields.join(", ")}</p>{/if}
      {#if optionalMissingFields().length > 0}<p class="field-hint" role="status">Optional placeholders left blank: {optionalMissingFields().join(", ")}. No values are inferred.</p>{/if}
      <iframe class="template-preview-frame" title="Sanitized template preview" sandbox="" srcdoc={renderResult.html}></iframe>
      <details><summary>Plain text</summary><pre class="template-plain-text">{renderResult.text}</pre></details>
      <p class="field-hint">Template revision {renderResult.revisions.template.revision}{renderResult.revisions.paymentProfile ? ` · payment profile revision ${renderResult.revisions.paymentProfile.revision}` : ""}</p>
    {:else if !loading && !approvedTemplate}
      <div class="panel-empty-state" role="status" data-testid="template-unconfigured"><h3>Template not configured</h3><p>No approved template is configured for this selection. No sample content is provided.</p></div>
    {:else}
      <div class="panel-empty-state" role="status"><h3>Preview is empty</h3><p>Choose a configured template and render it to see the safe preview.</p></div>
    {/if}
  </section>

  <section class="panel signature-panel" aria-labelledby="signature-title">
    <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true">S</span><div><h2 id="signature-heading">My signature</h2><p>Only the signed-in account can read or change this signature.</p></div></div></div>
    {#if loading}<div class="table-state" role="status">Loading your signature…</div>{:else}
      <form class="templates-grid" onsubmit={saveSignature}>
        <div class="field-group"><label for="signature-name">Display name</label><input id="signature-name" bind:value={signature.displayName} maxlength="120" required /></div>
        <div class="field-group"><label for="signature-title">Title</label><input id="signature-title" bind:value={signature.title} maxlength="120" required /></div>
        <div class="field-group"><label for="signature-phone">Phone</label><input id="signature-phone" bind:value={signature.phone} maxlength="80" /></div>
        <div class="field-group"><label for="signature-email">Email</label><input id="signature-email" type="email" bind:value={signature.email} maxlength="254" /></div>
        <div class="field-group templates-wide"><label for="signature-body">Signature text</label><textarea id="signature-body" bind:value={signature.body} maxlength="2000" required></textarea><span class="field-hint">{signatureExists ? "Update your saved signature." : "No signature is configured for this account yet."}</span></div>
        <div class="templates-actions"><button class="button button-primary" type="submit" disabled={signatureBusy || !signature.displayName || !signature.title || !signature.body}>{signatureBusy ? "Saving…" : "Save my signature"}</button></div>
      </form>
    {/if}
  </section>

  {#if isAdmin}
    <section class="panel template-admin-panel" aria-labelledby="template-admin-title">
      <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true">A</span><div><h2 id="template-admin-title">Template revisions</h2><p>Only enter text and placeholders from an owner-approved source.</p></div></div><button class="button button-secondary" type="button" onclick={resetTemplateDraft}>New draft</button></div>
      {#if revisions.length === 0}<div class="panel-empty-state" role="status"><h3>No template revisions</h3><p>New production databases do not include sample templates.</p></div>{:else}
        <div class="revision-list">{#each revisions as revision (revision.id)}<article class="revision-row"><div><strong>{revision.kind}{revision.variant ? ` · ${revision.variant}` : ""} · {revision.locale}{revision.propertyId === null ? " · Global" : ""}</strong><span>Revision {revision.revision} · {revision.status}</span></div><div class="revision-actions">{#if revision.status === "DRAFT"}<button class="button button-secondary" type="button" onclick={() => editTemplate(revision)}>Edit draft</button><button class="button button-secondary" type="button" onclick={() => void templateAction(revision, "approve")} disabled={!approvalReason.trim()}>Approve</button>{:else if revision.status === "APPROVED"}<button class="button button-secondary" type="button" onclick={() => void templateAction(revision, "retire")} disabled={!approvalReason.trim()}>Retire</button>{/if}</div></article>{/each}</div>
      {/if}
      <form class="template-admin-form" onsubmit={saveTemplate}>
        <h3>{templateDraftId ? "Edit draft" : "Create template draft"}</h3>
        <div class="field-group"><label for="template-subject">Subject template</label><input id="template-subject" bind:value={subjectTemplate} maxlength="500" required /></div>
        <div class="field-group templates-wide"><label for="template-body">Body template</label><textarea id="template-body" bind:value={bodyTemplate} maxlength="20000" required></textarea><span class="field-hint">Use exact allowlisted placeholder names such as guestName. Scriptable template expressions are rejected.</span></div>
        <div class="field-group templates-wide"><label for="template-required">Required field names</label><input id="template-required" bind:value={requiredFieldsText} maxlength="300" placeholder="guestName, checkIn" autocomplete="off" /></div>
        <div class="templates-actions"><button class="button button-primary" type="submit" disabled={busy || !propertyId}>{busy ? "Saving…" : templateDraftId ? "Update draft" : "Create draft"}</button></div>
      </form>
      <div class="field-group approval-reason"><label for="template-approval-reason">Approval or retirement reason</label><input id="template-approval-reason" bind:value={approvalReason} maxlength="500" /></div>
    </section>

    <section class="panel payment-admin-panel" aria-labelledby="payment-admin-title">
      <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true">$</span><div><h2 id="payment-admin-title">Payment profiles</h2><p>Admin only. Enter values only after owner approval.</p></div></div></div>
      {#if paymentProfiles.length === 0}<div class="panel-empty-state" role="status"><h3>No payment profiles</h3><p>Payment details remain empty until an owner-approved profile is entered.</p></div>{:else}
        <div class="revision-list">{#each paymentProfiles as profile (profile.id)}<article class="revision-row"><div><strong>{profile.locale} · Revision {profile.revision}</strong><span>{profile.status} · {profile.effectiveFrom}{profile.effectiveTo ? ` to ${profile.effectiveTo}` : " onward"}</span></div><div class="revision-actions">{#if profile.status === "DRAFT"}<button class="button button-secondary" type="button" onclick={() => editPayment(profile)}>Edit draft</button><button class="button button-secondary" type="button" onclick={() => void paymentAction(profile, "approve")}>Approve</button>{:else if profile.status === "APPROVED"}<button class="button button-secondary" type="button" onclick={() => void paymentAction(profile, "retire")}>Retire</button>{/if}</div></article>{/each}</div>
      {/if}
      <form class="template-admin-form" onsubmit={savePaymentProfile}>
        <h3>{paymentDraftId ? "Edit payment draft" : "Create payment profile draft"}</h3>
        <div class="field-group templates-wide"><label for="payment-details">Owner-approved details (JSON fields)</label><textarea id="payment-details" bind:value={paymentDetailsText} maxlength="5000" autocomplete="off"></textarea><span class="field-hint">The new confirmation forms use optional keys beneficiaryName, accountNo and bankName for bank profile details. The Details row displays the booking confirmation number. Enter only owner-approved account values.</span></div>
        <div class="field-group"><label for="payment-effective-from">Effective from</label><input id="payment-effective-from" type="date" bind:value={paymentEffectiveFrom} required /></div>
        <div class="field-group"><label for="payment-effective-to">Effective until (exclusive)</label><input id="payment-effective-to" type="date" bind:value={paymentEffectiveTo} /></div>
        <div class="field-group templates-wide"><label for="payment-reason">Reason for this payment-profile change</label><textarea id="payment-reason" bind:value={paymentReason} maxlength="500" required></textarea><span class="field-hint">Do not enter account numbers or payment instructions here.</span></div>
        <div class="templates-actions"><button class="button button-primary" type="submit" disabled={busy || !propertyId || !paymentReason.trim()}>{busy ? "Saving…" : paymentDraftId ? "Update draft" : "Create draft"}</button></div>
      </form>
    </section>
  {/if}
</main>

<style>
  .templates-content { display: grid; gap: 20px; }
  .templates-scope, .templates-preview, .signature-panel, .template-admin-panel, .payment-admin-panel { padding: 22px; }
  .templates-grid, .template-admin-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 20px; }
  .templates-wide { grid-column: 1 / -1; }
  .templates-grid .field-group, .template-admin-form .field-group, .approval-reason { display: flex; flex-direction: column; gap: 6px; }
  .templates-grid label, .template-admin-form label, .approval-reason label { color: var(--text-secondary); font-size: 12px; font-weight: 650; }
  .templates-grid input, .templates-grid select, .templates-grid textarea, .template-admin-form input, .template-admin-form textarea, .approval-reason input { width: 100%; border: 1px solid var(--border); border-radius: 9px; background: var(--surface); color: var(--text-primary); padding: 10px 12px; font: inherit; }
  .templates-grid textarea, .template-admin-form textarea { min-height: 112px; resize: vertical; }
  .templates-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .state-hint, .field-hint { color: var(--text-muted); font-size: 12px; }
  .template-preview-frame { width: 100%; min-height: 220px; border: 1px solid var(--border); border-radius: 10px; background: #fff; }
  .preview-subject { display: flex; gap: 12px; padding: 12px 0 16px; color: var(--text-primary); }
  .template-plain-text { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text-secondary); }
  .revision-list { display: grid; gap: 8px; margin-top: 16px; }
  .revision-row { display: flex; justify-content: space-between; align-items: center; gap: 14px; padding: 12px; border: 1px solid var(--border); border-radius: 10px; }
  .revision-row > div:first-child { display: grid; gap: 4px; }
  .revision-row span { color: var(--text-muted); font-size: 12px; }
  .revision-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .template-admin-form { border-top: 1px solid var(--border); padding-top: 18px; }
  .template-admin-form h3 { grid-column: 1 / -1; margin: 0; }
  .approval-reason { margin-top: 18px; max-width: 520px; }
  @media (max-width: 720px) {
    .templates-scope, .templates-preview, .signature-panel, .template-admin-panel, .payment-admin-panel { padding: 16px; }
    .templates-grid, .template-admin-form { grid-template-columns: 1fr; }
    .templates-wide, .template-admin-form h3 { grid-column: auto; }
    .revision-row { align-items: flex-start; flex-direction: column; }
  }
</style>
