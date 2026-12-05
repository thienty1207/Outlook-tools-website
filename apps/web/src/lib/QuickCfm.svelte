<script lang="ts">
  import { onMount } from "svelte";
  import { AlertCircle, CheckCircle2, FileText, Plus, RefreshCw, Trash2 } from "@lucide/svelte";
  import { copyOutlookBody, copyOutlookSubject, plainTextToSafeHtml } from "./outlook-clipboard";
  import { preferredWorkspaceLocale, preferredWorkspaceProperty } from "./workspace-preferences";

  type Locale = "vi" | "en";
  type Variant = "RESORT" | "VILLA";
  type Property = { id: string; code: string; name: string };
  type ApprovedTemplate = { subjectTemplate: string; bodyTemplate: string; requiredFields: string[] };
  type Room = { id: string; propertyId: string; code: string; label: string; active: boolean; aliases: string[] };
  type Service = {
    id: string;
    propertyId: string;
    code: string;
    label: string;
    aliases: string[];
    rateState: "effective" | "missing" | "conflict" | "date-mismatch";
    rate: { id: string; revision: number; amountVnd: string; unit: "PER_NIGHT" | "PER_PERSON" | "PER_STAY"; effectiveTo: string | null } | null;
  };
  type Policy = { topicKey: string; revisionId: string; revision: number; label: string; conditions: unknown };
  type Revision = { id: string; revision: number };
  type Issue = { code: string; field: string; message: string; blocking: true };
  type Warning = { code: string; field?: string; message: string };
  type Preview = {
    subject: string;
    html: string;
    text: string;
    missingFields: string[];
    warnings: Warning[];
    revisions: {
      template: Revision | null;
      paymentProfile: Revision | null;
      services: Array<{ code: string; id: string; revision: number }>;
      policies: Array<{ topicKey: string; id: string; revision: number }>;
    };
    ready: boolean;
    issues: Issue[];
  };
  type SelectedService = { key: string; code: string; quantity: string };
  type BookingLineResult = {
    parsed: {
      bookingCode: string | null;
      guestName: string | null;
      adultCount: number | null;
      childCountUnder12: number | null;
      checkIn: string | null;
      checkOut: string | null;
      nights: number | null;
      roomCode: string | null;
      roomCount: number | null;
      roomRateVnd: string | null;
      totalAmountManual: string | null;
      services: Array<{ code: string; quantity: number | null }>;
    };
    issues: Array<{ code: string; field: string; message: string; blocking: boolean }>;
    readyForReview: boolean;
  };

  let { userId }: { userId: string } = $props();
  let properties = $state<Property[]>([]);
  let propertiesLoading = $state(true);
  let propertiesError = $state("");
  let propertyId = $state("");
  let locale = $state<Locale | "">("");
  let variant = $state<Variant | "">("");
  let asOf = $state("");
  let rooms = $state<Room[]>([]);
  let services = $state<Service[]>([]);
  let policies = $state<Policy[]>([]);
  let selectedPolicyKeys = $state<string[]>([]);
  let scopeLoading = $state(false);
  let scopeError = $state("");
  let templateConfigured = $state(false);
  let templateUsesManualTotal = $state(false);
  let roomsLoaded = $state(false);
  let servicesLoading = $state(false);
  let servicesLoaded = $state(false);
  let scopeRequestId = 0;
  let servicesRequestId = 0;
  let generationRequestId = 0;

  let guestName = $state("");
  let checkIn = $state("");
  let checkOut = $state("");
  let roomCode = $state("");
  let roomCount = $state("");
  let roomRateVnd = $state("");
  let adultCount = $state("");
  let childCountUnder12 = $state("");
  let specialRequest = $state("");
  let confirmationNo = $state("");
  let totalAmountManual = $state("");
  let invoiceInfo = $state("");
  let childAge = $state("");
  let bookingChannel = $state("");
  let paymentMethod = $state("");
  let serviceCodeContext = $state("");
  let serviceToAdd = $state("");
  let serviceQuantity = $state("");
  let selectedServices = $state<SelectedService[]>([]);

  let bookingLine = $state("");
  let bookingLineBusy = $state(false);
  let bookingLineError = $state("");
  let bookingLineResult = $state<BookingLineResult | null>(null);
  let bookingLineRequestId = 0;

  let preview = $state<Preview | null>(null);
  let previewSubject = $state("");
  let previewBody = $state("");
  let previewEdited = $state(false);
  let generateBusy = $state(false);
  let generateError = $state("");
  let generateIssues = $state<Issue[]>([]);
  let clipboardBusy = $state(false);
  let clipboardStatus = $state("");

  const validStay = $derived(Boolean(checkIn && checkOut && checkOut > checkIn));
  const validRate = $derived(/^[1-9][0-9]{0,12}$/.test(roomRateVnd) && BigInt(roomRateVnd || "0") <= 1_000_000_000_000n);
  const validRoomCount = $derived(optionalIntegerIsValid(roomCount, 1, 1_000));
  const validAdultCount = $derived(optionalIntegerIsValid(adultCount, 0, 1_000));
  const validChildCount = $derived(optionalIntegerIsValid(childCountUnder12, 0, 1_000));
  const validChildAge = $derived(optionalIntegerIsValid(childAge, 0, 120));
  const validServiceQuantity = $derived(optionalIntegerIsValid(serviceQuantity, 1, 1_000));
  const scopeSelected = $derived(Boolean(propertyId && locale && variant && asOf));
  const configured = $derived(Boolean(scopeSelected && templateConfigured && roomsLoaded && rooms.length > 0));
  const canGenerate = $derived(Boolean(
    configured && selectedPolicyKeys.length > 0 && validStay && validRate && validRoomCount && validAdultCount && validChildCount && validChildAge && guestName.trim() && roomCode && servicesLoaded
    && !scopeLoading && !servicesLoading && !generateBusy,
  ));
  const cfmReadyToCopy = $derived(Boolean(preview?.ready && !generateBusy && !clipboardBusy));
  const canCopyCfmSubject = $derived(Boolean(cfmReadyToCopy && previewSubject.trim()));
  const canCopyCfmBody = $derived(Boolean(cfmReadyToCopy && previewBody.trim()));
  const selectedServicesForContext = $derived(selectedServices.map(({ code }) => code));

  onMount(() => {
    void loadProperties();
  });

  function invalidatePreview() {
    generationRequestId += 1;
    preview = null;
    previewSubject = "";
    previewBody = "";
    previewEdited = false;
    generateError = "";
    generateIssues = [];
    clipboardStatus = "";
  }

  function optionalIntegerIsValid(value: string, minimum: number, maximum: number): boolean {
    if (!value.trim()) return true;
    if (!/^\d+$/.test(value)) return false;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum;
  }

  function serviceRateLabel(service: Service): string {
    if (service.rateState === "date-mismatch") return " · rate differs between selected date and stay";
    if (service.rate) return ` · ${service.rate.amountVnd} VND / ${service.rate.unit}`;
    return service.rateState === "conflict" ? " · rate conflict" : " · no approved rate";
  }

  async function loadProperties() {
    propertiesLoading = true;
    propertiesError = "";
    try {
      const response = await fetch("/api/kb/properties", { credentials: "same-origin", headers: { accept: "application/json" } });
      if (!response.ok) throw new Error("properties-unavailable");
      const result = await response.json() as { items: Property[] };
      properties = result.items;
      propertyId = preferredWorkspaceProperty(properties, userId, propertyId);
      locale = preferredWorkspaceLocale(userId, "");
    } catch {
      propertiesError = "Properties could not be loaded. Check the connection and try again.";
    } finally {
      propertiesLoading = false;
    }
  }

  function scopeChanged(change: "property" | "locale" | "variant" | "asOf") {
    invalidatePreview();
    bookingLineRequestId += 1;
    bookingLineResult = null;
    bookingLineError = "";
    bookingLineBusy = false;
    templateUsesManualTotal = false;
    if (change === "property" || change === "locale" || change === "variant") totalAmountManual = "";
    if (change === "property" || change === "locale") {
      roomCode = "";
      selectedServices = [];
      serviceCodeContext = "";
    } else if (change === "asOf") {
      selectedServices = [];
      serviceCodeContext = "";
    }
    rooms = [];
    services = [];
    policies = [];
    selectedPolicyKeys = [];
    templateConfigured = false;
    roomsLoaded = false;
    servicesLoaded = false;
    scopeError = "";
    servicesRequestId += 1;
    if (scopeSelected) void loadScope();
  }

  async function loadScope() {
    if (!scopeSelected) return;
    const requestId = ++scopeRequestId;
    const selectedProperty = propertyId;
    const selectedLocale = locale as Locale;
    const selectedVariant = variant as Variant;
    const selectedAsOf = asOf;
    scopeLoading = true;
    scopeError = "";
    try {
      const params = new URLSearchParams({ propertyId: selectedProperty, locale: selectedLocale });
      const templateParams = new URLSearchParams({ propertyId: selectedProperty, kind: "CFM", locale: selectedLocale, variant: selectedVariant });
      const policyParams = new URLSearchParams({ propertyId: selectedProperty, locale: selectedLocale, asOf: selectedAsOf, page: "1", limit: "100" });
      const [templateResponse, roomResponse, policyResponse] = await Promise.all([
        fetch(`/api/templates?${templateParams}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
        fetch(`/api/catalog/rooms?${params}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
        fetch(`/api/kb/topics?${policyParams}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
      ]);
      if (requestId !== scopeRequestId) return;
      if (!templateResponse.ok || !roomResponse.ok || !policyResponse.ok) throw new Error("scope-unavailable");
      const [templateResult, roomResult, policyResult] = await Promise.all([
        templateResponse.json() as Promise<{ configured: boolean; item: ApprovedTemplate | null }>,
        roomResponse.json() as Promise<{ items: Room[] }>,
        policyResponse.json() as Promise<{ items: Array<Policy & { contentType?: string }>; page: number; limit: number; total: number }>,
      ]);
      if (requestId !== scopeRequestId) return;
      const allPolicyItems = [...policyResult.items];
      const policyPageCount = Math.ceil(policyResult.total / policyResult.limit);
      if (!Number.isSafeInteger(policyPageCount) || policyPageCount > 1_000) throw new Error("policy-list-too-large");
      for (let page = 2; page <= policyPageCount; page += 1) {
        const pageParams = new URLSearchParams({
          propertyId: selectedProperty,
          locale: selectedLocale,
          asOf: selectedAsOf,
          page: String(page),
          limit: "100",
        });
        const nextResponse = await fetch(`/api/kb/topics?${pageParams}`, { credentials: "same-origin", headers: { accept: "application/json" } });
        if (!nextResponse.ok) throw new Error("scope-unavailable");
        const nextPage = await nextResponse.json() as { items: Array<Policy & { contentType?: string }>; page: number; limit: number; total: number };
        if (requestId !== scopeRequestId) return;
        allPolicyItems.push(...nextPage.items);
      }
      templateConfigured = templateResult.configured;
      templateUsesManualTotal = templateResult.item !== null && (
        templateResult.item.requiredFields.includes("totalAmountManual")
        || /\{\{\s*totalAmountManual\s*\}\}/.test(`${templateResult.item.subjectTemplate}\n${templateResult.item.bodyTemplate}`)
      );
      if (!templateUsesManualTotal) totalAmountManual = "";
      rooms = roomResult.items;
      policies = allPolicyItems.filter((policy) => policy.contentType === "POLICY");
      roomsLoaded = true;
    } catch {
      if (requestId === scopeRequestId) {
        scopeError = "Approved CFM sources could not be loaded. Retry or check the selected property.";
        templateConfigured = false;
        rooms = [];
        policies = [];
        roomsLoaded = false;
      }
    } finally {
      if (requestId === scopeRequestId) scopeLoading = false;
    }
    if (validStay) await loadServices();
  }

  async function loadServices() {
    if (!propertyId || !locale || !asOf || !validStay) {
      services = [];
      servicesLoaded = false;
      return;
    }
    const requestId = ++servicesRequestId;
    servicesLoading = true;
    servicesLoaded = false;
    scopeError = "";
    const stayParams = new URLSearchParams({ propertyId, locale, stayFrom: checkIn, stayTo: checkOut });
    const dateParams = new URLSearchParams({ propertyId, locale, asOf });
    try {
      const [stayResponse, dateResponse] = await Promise.all([
        fetch(`/api/catalog/services?${stayParams}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
        fetch(`/api/catalog/services?${dateParams}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
      ]);
      if (!stayResponse.ok || !dateResponse.ok) throw new Error("service-list-unavailable");
      const [stayResult, dateResult] = await Promise.all([
        stayResponse.json() as Promise<{ items: Service[] }>,
        dateResponse.json() as Promise<{ items: Service[] }>,
      ]);
      if (requestId !== servicesRequestId) return;
      const ratesAtDate = new Map(dateResult.items.map((service) => [service.id, service]));
      services = stayResult.items.map((service) => {
        if (service.rateState !== "effective" || !service.rate) return service;
        const serviceAtDate = ratesAtDate.get(service.id);
        if (serviceAtDate?.rateState === "effective" && serviceAtDate.rate?.id === service.rate.id) return service;
        return { ...service, rateState: "date-mismatch" as const, rate: null };
      });
      servicesLoaded = true;
    } catch {
      if (requestId === servicesRequestId) {
        services = [];
        scopeError = "Approved service rates could not be verified for the selected date and full stay. Retry before generating.";
        servicesLoaded = false;
      }
    } finally {
      if (requestId === servicesRequestId) servicesLoading = false;
    }
  }

  function datesChanged() {
    invalidatePreview();
    selectedServices = [];
    serviceToAdd = "";
    serviceCodeContext = "";
    services = [];
    servicesLoaded = false;
    if (validStay && propertyId && locale && asOf) void loadServices();
  }

  async function parseBookingLine() {
    if (!propertyId || !locale || !bookingLine.trim()) return;
    const requestId = ++bookingLineRequestId;
    bookingLineBusy = true;
    bookingLineError = "";
    bookingLineResult = null;
    try {
      const response = await fetch("/api/cfm/parse", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ input: bookingLine, propertyId, locale }),
      });
      if (requestId !== bookingLineRequestId) return;
      if (!response.ok) throw new Error("parse-unavailable");
      bookingLineResult = await response.json() as BookingLineResult;
    } catch {
      if (requestId === bookingLineRequestId) bookingLineError = "Booking line could not be parsed. Check the format and try again.";
    } finally {
      if (requestId === bookingLineRequestId) bookingLineBusy = false;
    }
  }

  function bookingLineChanged() {
    bookingLineRequestId += 1;
    bookingLineResult = null;
    bookingLineError = "";
    bookingLineBusy = false;
  }

  function applyParsedBookingLine() {
    if (!bookingLineResult) return;
    const { parsed } = bookingLineResult;
    guestName = parsed.guestName ?? "";
    adultCount = parsed.adultCount === null ? "" : String(parsed.adultCount);
    childCountUnder12 = parsed.childCountUnder12 === null ? "" : String(parsed.childCountUnder12);
    checkIn = parsed.checkIn ?? "";
    checkOut = parsed.checkOut ?? "";
    roomCode = parsed.roomCode ?? "";
    roomCount = parsed.roomCount === null ? "" : String(parsed.roomCount);
    roomRateVnd = parsed.roomRateVnd ?? "";
    totalAmountManual = parsed.totalAmountManual ?? "";
    confirmationNo = "";
    specialRequest = "";
    invoiceInfo = "";
    childAge = "";
    bookingChannel = "";
    paymentMethod = "";
    selectedPolicyKeys = [];
    serviceCodeContext = "";
    datesChanged();
    selectedServices = parsed.services.map((service) => ({
      key: crypto.randomUUID(),
      code: service.code,
      quantity: service.quantity === null ? "" : String(service.quantity),
    }));
    const uniqueServices = [...new Set(parsed.services.map(({ code }) => code))];
    if (uniqueServices.length === 1) serviceCodeContext = uniqueServices[0]!;
  }

  function togglePolicy(topicKey: string) {
    selectedPolicyKeys = selectedPolicyKeys.includes(topicKey)
      ? selectedPolicyKeys.filter((key) => key !== topicKey)
      : [...selectedPolicyKeys, topicKey];
    invalidatePreview();
  }

  function addService() {
    if (!serviceToAdd || !validServiceQuantity) return;
    const quantity = serviceQuantity.trim() ? Number(serviceQuantity) : undefined;
    selectedServices = [...selectedServices, {
      key: crypto.randomUUID(),
      code: serviceToAdd,
      quantity: quantity === undefined ? "" : String(quantity),
    }];
    serviceToAdd = "";
    serviceQuantity = "";
    invalidatePreview();
  }

  function removeService(key: string) {
    selectedServices = selectedServices.filter((service) => service.key !== key);
    if (!selectedServices.some(({ code }) => code === serviceCodeContext)) serviceCodeContext = selectedServices.length === 1 ? selectedServices[0]!.code : "";
    invalidatePreview();
  }

  function optionalNumber(value: string): number | undefined {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    return Number.isInteger(parsed) ? parsed : undefined;
  }

  function generationBody() {
    return {
      propertyId,
      locale,
      variant,
      asOf,
      booking: {
        guestName: guestName.trim(),
        checkIn,
        checkOut,
        roomCode,
        roomRateVnd,
        services: selectedServices.map((service) => ({
          code: service.code,
          ...(service.quantity ? { quantity: Number(service.quantity) } : {}),
        })),
        ...(roomCount.trim() ? { roomCount: optionalNumber(roomCount) } : {}),
        ...(adultCount.trim() ? { adultCount: optionalNumber(adultCount) } : {}),
        ...(childCountUnder12.trim() ? { childCountUnder12: optionalNumber(childCountUnder12) } : {}),
        ...(specialRequest.trim() ? { specialRequest: specialRequest.trim() } : {}),
        ...(confirmationNo.trim() ? { confirmationNo: confirmationNo.trim() } : {}),
        ...(templateUsesManualTotal && totalAmountManual.trim() ? { totalAmountManual } : {}),
        ...(invoiceInfo.trim() ? { invoiceInfo: invoiceInfo.trim() } : {}),
      },
      context: {
        policyTopicKeys: selectedPolicyKeys,
        ...(childAge.trim() ? { childAge: optionalNumber(childAge) } : {}),
        ...(bookingChannel.trim() ? { bookingChannel: bookingChannel.trim() } : {}),
        ...(paymentMethod.trim() ? { paymentMethod: paymentMethod.trim() } : {}),
        ...(serviceCodeContext ? { serviceCode: serviceCodeContext } : {}),
      },
    };
  }

  async function generatePreview() {
    if (!canGenerate) return;
    generateBusy = true;
    generateError = "";
    generateIssues = [];
    invalidatePreview();
    const requestId = generationRequestId;
    try {
      const response = await fetch("/api/cfm/generate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(generationBody()),
      });
      if (requestId !== generationRequestId) return;
      const result = await response.json() as Preview & { error?: { message?: string } };
      if (requestId !== generationRequestId) return;
      if (response.ok || response.status === 422 && Array.isArray(result.issues)) {
        preview = result;
        previewSubject = result.subject;
        previewBody = result.text;
        generateIssues = result.issues ?? [];
      } else {
        generateError = response.status === 503
          ? "CFM generation is temporarily unavailable. Try again."
          : "Check the booking fields and approved sources, then try again.";
      }
    } catch {
      if (requestId === generationRequestId) {
        generateError = "CFM preview could not be generated. Check the connection and try again.";
      }
    } finally {
      generateBusy = false;
    }
  }

  function editPreview() {
    previewEdited = true;
  }

  function selectPreviewField(fieldId: string) {
    const field = document.getElementById(fieldId);
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.focus();
      field.select();
    }
  }

  async function copyCfmSubject() {
    if (!canCopyCfmSubject) return;
    clipboardBusy = true;
    clipboardStatus = "";
    try {
      const result = await copyOutlookSubject(previewSubject);
      clipboardStatus = result === "text" ? "CFM subject copied as plain text." : "Automatic copy failed. The subject is selected; copy it manually.";
      if (result === "manual") selectPreviewField("cfm-preview-subject");
    } catch {
      clipboardStatus = "Automatic copy failed. The subject is selected; copy it manually.";
      selectPreviewField("cfm-preview-subject");
    } finally {
      clipboardBusy = false;
    }
  }

  async function copyCfmBody() {
    if (!canCopyCfmBody || !preview) return;
    clipboardBusy = true;
    clipboardStatus = "";
    const html = previewBody === preview.text ? preview.html : plainTextToSafeHtml(previewBody);
    try {
      const result = await copyOutlookBody(html, previewBody);
      clipboardStatus = result === "html"
        ? "CFM body copied as HTML for Outlook."
        : result === "text"
          ? "CFM body copied as plain text."
          : "Automatic copy failed. The preview body is selected; copy it manually.";
      if (result === "manual") selectPreviewField("cfm-preview-body");
    } catch {
      clipboardStatus = "Automatic copy failed. The preview body is selected; copy it manually.";
      selectPreviewField("cfm-preview-body");
    } finally {
      clipboardBusy = false;
    }
  }

  function fieldChanged() {
    invalidatePreview();
  }
</script>

<main class="main-content cfm-page">
  <div class="page-heading">
    <div>
      <p class="eyebrow">Reservation tools</p>
      <h1>Quick CFM</h1>
      <p class="page-description">Enter the booking details confirmed by the guest, then review the approved template and current catalog sources.</p>
      {#if propertyId && locale}
        <p class="page-description" role="status" aria-label="Current CFM scope" data-testid="cfm-scope">
          {properties.find((entry) => entry.id === propertyId)?.name ?? "Selected property"}
          {#if properties.find((entry) => entry.id === propertyId)?.code} · {properties.find((entry) => entry.id === propertyId)?.code}{/if}
          · {locale === "en" ? "English" : "Tiếng Việt"} · {variant || "Variant not selected"} · {asOf || "Date not selected"}
        </p>
      {/if}
    </div>
  </div>

  {#if propertiesError}
    <div class="state-panel error-panel" role="alert">
      <AlertCircle size={19} aria-hidden="true" />
      <div><h2>Properties unavailable</h2><p>{propertiesError}</p><button class="button button-secondary" type="button" onclick={() => void loadProperties()}><RefreshCw size={15} aria-hidden="true" />Retry</button></div>
    </div>
  {:else if propertiesLoading}
    <div class="state-panel" role="status"><span class="spinner" aria-hidden="true"></span><p>Loading active properties…</p></div>
  {:else if properties.length === 0}
    <div class="state-panel empty-panel" role="status"><FileText size={20} aria-hidden="true" /><div><h2>No property is configured</h2><p>Add an approved property and catalog before generating a CFM.</p></div></div>
  {/if}

  <div class="cfm-layout">
    <section class="panel cfm-form-panel" aria-labelledby="cfm-form-heading">
      <div class="panel-heading">
        <div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><FileText size={17} /></span><div><h2 id="cfm-form-heading">Booking details</h2><p>Enter booking information, then review every parsed field before generating a CFM.</p></div></div>
      </div>

      <div class="cfm-scope-grid">
        <div class="field-group"><label for="cfm-property">Property</label><select id="cfm-property" value={propertyId} onchange={(event) => { propertyId = event.currentTarget.value; scopeChanged("property"); }} disabled={propertiesLoading || properties.length === 0}><option value="">Select property</option>{#each properties as property (property.id)}<option value={property.id}>{property.name} · {property.code}</option>{/each}</select></div>
        <div class="field-group"><label for="cfm-locale">Language</label><select id="cfm-locale" value={locale} onchange={(event) => { locale = event.currentTarget.value as Locale | ""; scopeChanged("locale"); }}><option value="">Select language</option><option value="en">English</option><option value="vi">Tiếng Việt</option></select></div>
        <div class="field-group"><label for="cfm-variant">CFM variant</label><select id="cfm-variant" value={variant} onchange={(event) => { variant = event.currentTarget.value as Variant | ""; scopeChanged("variant"); }}><option value="">Select variant</option><option value="RESORT">Resort</option><option value="VILLA">Villa</option></select></div>
        <div class="field-group"><label for="cfm-as-of">Applicable date</label><input id="cfm-as-of" type="date" value={asOf} onchange={(event) => { asOf = event.currentTarget.value; scopeChanged("asOf"); }} /></div>
      </div>

      {#if scopeSelected && scopeLoading}
        <div class="inline-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading approved templates, rooms and policies…</div>
      {:else if scopeError}
        <div class="inline-state error-message" role="alert"><p>{scopeError}</p><button class="button button-secondary" type="button" onclick={() => void loadScope()}>Retry</button></div>
      {:else if scopeSelected && roomsLoaded}
        {#if !templateConfigured}<div class="inline-state empty-message" role="status">No approved CFM template is configured for this property, language and variant.</div>{/if}
        {#if rooms.length === 0}<div class="inline-state empty-message" role="status">No active rooms are configured for this property.</div>{/if}
      {:else if !scopeSelected}
        <div class="inline-state" role="status">Select a property, language, CFM variant and applicable date to load approved sources.</div>
      {/if}

      <div class="cfm-section-heading"><h3>Parse booking line</h3><p>Use one line with labelled fields separated by |. Keep this order: booking code, guest name, adults, children under 12, check-in, check-out, nights, room type, room rate, services or surcharges, total.</p></div>
      <p class="field-hint cfm-service-hint">Use the selected language's full-year date format. Room quantities use <code>N × room code</code>; service quantities use <code>service code xN</code> or <code>N x service code</code>. Enter the confirmed room rate with <code>VND/room/night</code>. BRT keeps the booking code for reference; enter the CFM confirmation number separately.</p>
      <div class="field-group cfm-wide-field"><label for="cfm-booking-line">Booking line</label><textarea id="cfm-booking-line" rows="4" maxlength="500" value={bookingLine} oninput={(event) => { bookingLine = event.currentTarget.value; bookingLineChanged(); }} disabled={!propertyId || !locale} aria-describedby="cfm-booking-line-hint"></textarea><span id="cfm-booking-line-hint" class="field-hint">Maximum 500 characters. Parsed content stays in this page and is cleared when you leave or change scope.</span></div>
      <div class="cfm-form-actions"><button class="button button-secondary" type="button" onclick={() => void parseBookingLine()} disabled={!propertyId || !locale || !bookingLine.trim() || bookingLineBusy}>{#if bookingLineBusy}<span class="spinner" aria-hidden="true"></span>Parsing…{:else}Parse booking line{/if}</button></div>
      {#if bookingLineError}<p class="form-error" role="alert">{bookingLineError}</p>{/if}
      {#if bookingLineResult}
        <div class="inline-state" data-testid="booking-parse-status" role="status">{bookingLineResult.readyForReview ? "Booking fields are ready for review." : "Review the parsed fields and resolve the listed issues."}{#if bookingLineResult.parsed.bookingCode}<p data-testid="parsed-booking-code">Booking code for reference: {bookingLineResult.parsed.bookingCode}. Enter the CFM confirmation number separately.</p>{/if}</div>
        {#if bookingLineResult.issues.length > 0}<div class="cfm-issue-list" data-testid="booking-parse-issues" role="alert"><h3>Booking line issues</h3>{#each bookingLineResult.issues as item, index (`${item.code}-${item.field}-${index}`)}<p><AlertCircle size={15} aria-hidden="true" />{item.message}</p>{/each}</div>{/if}
        <div class="cfm-form-actions"><button class="button button-secondary" type="button" onclick={applyParsedBookingLine} disabled={bookingLineResult.issues.some((item) => item.code === "INVALID_FORMAT" && item.field === "services")}>Apply parsed fields for review</button></div>
      {/if}

      <div class="cfm-section-heading"><h3>Stay and room</h3><p>Room rate is entered by staff and is never calculated.</p></div>
      <div class="cfm-form-grid">
        <div class="field-group"><label for="cfm-guest">Guest name</label><input id="cfm-guest" value={guestName} maxlength="200" autocomplete="off" oninput={(event) => { guestName = event.currentTarget.value; fieldChanged(); }} /></div>
        <div class="field-group"><label for="cfm-confirmation">Confirmation number</label><input id="cfm-confirmation" value={confirmationNo} maxlength="120" autocomplete="off" oninput={(event) => { confirmationNo = event.currentTarget.value; fieldChanged(); }} /></div>
        <div class="field-group"><label for="cfm-check-in">Check-in</label><input id="cfm-check-in" type="date" value={checkIn} onchange={(event) => { checkIn = event.currentTarget.value; datesChanged(); }} /></div>
        <div class="field-group"><label for="cfm-check-out">Check-out</label><input id="cfm-check-out" type="date" value={checkOut} onchange={(event) => { checkOut = event.currentTarget.value; datesChanged(); }} /></div>
        <div class="field-group"><label for="cfm-room">Room</label><select id="cfm-room" value={roomCode} onchange={(event) => { roomCode = event.currentTarget.value; fieldChanged(); }} disabled={!roomsLoaded || rooms.length === 0}><option value="">Select room</option>{#each rooms as room (room.id)}<option value={room.code}>{room.code} · {room.label}</option>{/each}</select></div>
        <div class="field-group"><label for="cfm-room-count">Room count</label><input id="cfm-room-count" type="number" min="1" max="1000" value={roomCount} aria-invalid={Boolean(roomCount.trim()) && !validRoomCount} oninput={(event) => { roomCount = event.currentTarget.value; fieldChanged(); }} />{#if roomCount.trim() && !validRoomCount}<span class="field-error" role="alert">Room count must be a whole number between 1 and 1,000.</span>{/if}</div>
        <div class="field-group"><label for="cfm-room-rate">Room rate (VND, entered by staff)</label><input id="cfm-room-rate" value={roomRateVnd} inputmode="numeric" autocomplete="off" oninput={(event) => { roomRateVnd = event.currentTarget.value; fieldChanged(); }} /><span class="field-hint">Enter the confirmed rate as a whole VND amount. BRT will not calculate a room or stay total.</span></div>
        <div class="field-group"><label for="cfm-adult-count">Adults</label><input id="cfm-adult-count" type="number" min="0" max="1000" value={adultCount} aria-invalid={Boolean(adultCount.trim()) && !validAdultCount} oninput={(event) => { adultCount = event.currentTarget.value; fieldChanged(); }} />{#if adultCount.trim() && !validAdultCount}<span class="field-error" role="alert">Adult count must be a whole number from 0 to 1,000.</span>{/if}</div>
        <div class="field-group"><label for="cfm-child-count">Children under 12</label><input id="cfm-child-count" type="number" min="0" max="1000" value={childCountUnder12} aria-invalid={Boolean(childCountUnder12.trim()) && !validChildCount} oninput={(event) => { childCountUnder12 = event.currentTarget.value; fieldChanged(); }} />{#if childCountUnder12.trim() && !validChildCount}<span class="field-error" role="alert">Child count must be a whole number from 0 to 1,000.</span>{/if}</div>
      </div>

      <div class="cfm-section-heading"><h3>Services</h3><p>Approved service rates show their unit. Quantity is kept as entered; no total is calculated.</p></div>
      {#if !validStay}
        <p class="field-hint cfm-service-hint">Enter a valid check-in and check-out date to load service rates covering the whole stay.</p>
      {:else if servicesLoading}
        <div class="inline-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading approved service rates for this stay…</div>
      {:else if servicesLoaded && services.length === 0}
        <div class="inline-state empty-message" role="status">No active services are configured for this property.</div>
      {:else}
        <div class="cfm-service-add">
          <div class="field-group"><label for="cfm-service">Service</label><select id="cfm-service" value={serviceToAdd} onchange={(event) => { serviceToAdd = event.currentTarget.value; }} disabled={!servicesLoaded}><option value="">Select service</option>{#each services as service (service.id)}<option value={service.code} disabled={service.rateState !== "effective" || !service.rate}>{service.code} · {service.label}{serviceRateLabel(service)}</option>{/each}</select></div>
          <div class="field-group"><label for="cfm-service-quantity">Service quantity</label><input id="cfm-service-quantity" type="number" min="1" max="1000" value={serviceQuantity} aria-invalid={Boolean(serviceQuantity.trim()) && !validServiceQuantity} oninput={(event) => serviceQuantity = event.currentTarget.value} />{#if serviceQuantity.trim() && !validServiceQuantity}<span class="field-error" role="alert">Service quantity must be a whole number between 1 and 1,000.</span>{/if}</div>
          <button class="button button-secondary" type="button" onclick={addService} disabled={!serviceToAdd || !validServiceQuantity}><Plus size={15} aria-hidden="true" />Add service</button>
        </div>
      {/if}
      {#if selectedServices.length > 0}
        <ul class="cfm-selected-services" aria-label="Selected services">
          {#each selectedServices as selected (selected.key)}
            {@const service = services.find((item) => item.code === selected.code)}
            <li><div><strong>{service?.label ?? selected.code}</strong><span>{service?.code} · {service?.rate?.amountVnd ?? "Rate unavailable"} VND / {service?.rate?.unit ?? "unit unavailable"}{selected.quantity ? ` · quantity ${selected.quantity}` : ""}</span><span>Rate revision {service?.rate?.revision ?? "unavailable"}</span></div><button class="icon-button" type="button" aria-label={`Remove ${selected.code}`} onclick={() => removeService(selected.key)}><Trash2 size={15} aria-hidden="true" /></button></li>
          {/each}
        </ul>
      {/if}
      {#if selectedServicesForContext.length > 1}
        <div class="field-group cfm-context-service"><label for="cfm-policy-service">Service context for selected policies</label><select id="cfm-policy-service" value={serviceCodeContext} onchange={(event) => { serviceCodeContext = event.currentTarget.value; fieldChanged(); }}><option value="">Select service context</option>{#each [...new Set(selectedServicesForContext)] as code (code)}<option value={code}>{code}</option>{/each}</select></div>
      {/if}

      <div class="cfm-section-heading"><h3>Approved policies</h3><p>Choose only the approved policy revisions that apply to this booking.</p></div>
      {#if policies.length === 0}
        <div class="inline-state empty-message" role="status">No approved policies are configured for this property, language and date.</div>
      {:else}
        <div class="cfm-policy-list">
          {#each policies as policy (policy.topicKey)}
            <label class="cfm-policy-option"><input type="checkbox" checked={selectedPolicyKeys.includes(policy.topicKey)} onchange={() => togglePolicy(policy.topicKey)} /><span><strong>{policy.label}</strong><small>{policy.topicKey} · Revision {policy.revision}</small></span></label>
          {/each}
        </div>
      {/if}
      {#if selectedPolicyKeys.length > 0}
        <div class="cfm-form-grid cfm-context-grid">
          <div class="field-group"><label for="cfm-child-age">Child age for policy checks</label><input id="cfm-child-age" type="number" min="0" max="120" value={childAge} aria-invalid={Boolean(childAge.trim()) && !validChildAge} oninput={(event) => { childAge = event.currentTarget.value; fieldChanged(); }} />{#if childAge.trim() && !validChildAge}<span class="field-error" role="alert">Child age must be a whole number between 0 and 120.</span>{/if}</div>
          <div class="field-group"><label for="cfm-booking-channel">Booking channel</label><input id="cfm-booking-channel" value={bookingChannel} autocomplete="off" oninput={(event) => { bookingChannel = event.currentTarget.value; fieldChanged(); }} /></div>
          <div class="field-group"><label for="cfm-payment-method">Payment method</label><input id="cfm-payment-method" value={paymentMethod} autocomplete="off" oninput={(event) => { paymentMethod = event.currentTarget.value; fieldChanged(); }} /></div>
        </div>
      {/if}

      <div class="cfm-section-heading"><h3>Manual booking fields</h3><p>Optional amounts are accepted only when staff enters them directly.</p></div>
      <div class="cfm-form-grid">
        {#if templateUsesManualTotal}<div class="field-group"><label for="cfm-total">Manual total (VND)</label><input id="cfm-total" value={totalAmountManual} inputmode="numeric" autocomplete="off" oninput={(event) => { totalAmountManual = event.currentTarget.value; fieldChanged(); }} /></div>{/if}
        <div class="field-group cfm-wide-field"><label for="cfm-invoice">Invoice information</label><input id="cfm-invoice" value={invoiceInfo} maxlength="1000" autocomplete="off" oninput={(event) => { invoiceInfo = event.currentTarget.value; fieldChanged(); }} /></div>
        <div class="field-group cfm-wide-field"><label for="cfm-special-request">Special request</label><textarea id="cfm-special-request" value={specialRequest} maxlength="1000" oninput={(event) => { specialRequest = event.currentTarget.value; fieldChanged(); }}></textarea></div>
      </div>

      {#if generateIssues.length > 0}
        <div class="cfm-issue-list" role="alert"><h3>Review these issues</h3>{#each generateIssues as item, index (`${item.code}-${item.field}-${index}`)}<p><AlertCircle size={15} aria-hidden="true" />{item.message}</p>{/each}</div>
      {/if}
      {#if generateError}<p class="form-error" role="alert">{generateError}</p>{/if}
      <div class="cfm-form-actions">
        <button class="button button-primary" type="button" onclick={() => void generatePreview()} disabled={!canGenerate}>{#if generateBusy}<span class="spinner" aria-hidden="true"></span>Generating…{:else}<FileText size={16} aria-hidden="true" />Generate preview{/if}</button>
        {#if configured && policies.length > 0 && selectedPolicyKeys.length === 0}<span class="field-hint">Select an approved policy that applies to this booking before generating.</span>{/if}
        {#if configured && policies.length === 0}<span class="field-hint">Generation is unavailable until an approved policy is configured for this property and language.</span>{/if}
        {#if !configured && scopeSelected && !scopeLoading && !scopeError}<span class="field-hint">Generation is unavailable until the property has an approved CFM template and active room.</span>{/if}
      </div>
    </section>

    <section class="panel cfm-preview-panel" aria-labelledby="cfm-preview-heading">
      <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><CheckCircle2 size={17} /></span><div><h2 id="cfm-preview-heading">Review CFM</h2><p>Preview stays in this page until you reload or leave.</p></div></div></div>
      {#if preview}
        <div class="cfm-preview-state" data-testid="cfm-preview" aria-live="polite">
          {#if !preview.ready}<div class="preview-not-ready" role="status"><AlertCircle size={16} aria-hidden="true" />Complete the missing approved template fields before using this preview.</div>{/if}
          {#if preview.missingFields.length > 0}<div class="cfm-missing-fields"><strong>Missing fields</strong><ul>{#each preview.missingFields as field (field)}<li>{field}</li>{/each}</ul></div>{/if}
          <div class="field-group"><label for="cfm-preview-subject">Preview subject</label><input id="cfm-preview-subject" value={previewSubject} oninput={(event) => { previewSubject = event.currentTarget.value; editPreview(); }} /></div>
          <div class="field-group"><label for="cfm-preview-body">Preview body</label><textarea id="cfm-preview-body" rows="16" value={previewBody} oninput={(event) => { previewBody = event.currentTarget.value; editPreview(); }}></textarea></div>
          {#if previewEdited}<p class="form-warning" role="status">Preview edited manually. Booking details still match the generated revision.</p>{/if}
          {#if preview.warnings.length > 0}<div class="cfm-preview-notes"><h3>Warnings</h3>{#each preview.warnings as warning, index (`${warning.code}-${index}`)}<p>{warning.message}</p>{/each}</div>{/if}
          <div class="cfm-revisions" data-testid="cfm-revisions"><h3>Source revisions</h3>{#if preview.revisions.template}<p>Template · Revision {preview.revisions.template.revision}</p>{/if}{#if preview.revisions.paymentProfile}<p>Payment profile · Revision {preview.revisions.paymentProfile.revision}</p>{/if}{#each preview.revisions.services as item, index (`${item.code}-${item.id}-${index}`)}<p>Service {item.code} · Revision {item.revision}</p>{/each}{#each preview.revisions.policies as item (item.topicKey)}<p>Policy {item.topicKey} · Revision {item.revision}</p>{/each}</div>
          <div class="cfm-copy-actions">
            <button class="button button-secondary" type="button" onclick={() => void copyCfmSubject()} disabled={!canCopyCfmSubject}>{clipboardBusy ? "Copying…" : "Copy subject"}</button>
            <button class="button button-primary" type="button" onclick={() => void copyCfmBody()} disabled={!canCopyCfmBody}>{clipboardBusy ? "Copying…" : "Copy body to Outlook"}</button>
          </div>
          {#if clipboardStatus}<p class="cfm-clipboard-status" role="status" aria-label="Clipboard status">{clipboardStatus}</p>{/if}
        </div>
      {:else}
        <div class="cfm-preview-empty" data-testid="cfm-preview" role="status"><span class="empty-state-icon"><FileText size={20} aria-hidden="true" /></span><h3>No preview yet</h3><p>{configured ? "Complete the booking details and generate a preview." : "Select configured approved sources before generating a preview."}</p></div>
      {/if}
      {#if !preview && propertyId && roomCode && guestName}<p class="cfm-stale-preview" role="status">Generate a new preview after changing any booking detail.</p>{/if}
    </section>
  </div>
</main>
