<script lang="ts">
  import { onMount } from "svelte";
  import { AlertCircle, Check, ChevronDown, FileText, Heart, Mail, Plus, RefreshCw, Search, X } from "@lucide/svelte";
  import { copyOutlookBody, copyOutlookSubject, plainTextToSafeHtml } from "./outlook-clipboard";
  import { preferredWorkspaceLocale, preferredWorkspaceProperty } from "./workspace-preferences";

  type Locale = "vi" | "en";
  type Property = { id: string; code: string; name: string };
  type ApprovedTopic = {
    topicId: string;
    topicKey: string;
    revisionId: string;
    revision: number;
    label: string;
    contentType: "INFO" | "POLICY";
    body: string;
    conditions: unknown;
    effectiveFrom: string;
    effectiveTo: string | null;
    aliases: string[];
  };
  type SearchResult = {
    targetType: "TOPIC" | "SERVICE_CODE";
    key: string;
    topicKey?: string;
    topicId?: string;
    label: string;
    revisionId: string | null;
    aliases: string[];
    matchingAlias: string | null;
    matchType: "CODE" | "ALIAS" | "FUZZY";
  };
  type CatalogService = {
    id: string;
    code: string;
    label: string;
    rateState: "effective" | "missing" | "conflict";
    rate: { id: string; revision: number; amountVnd: string; unit: string } | null;
  };
  type CatalogRoom = { id: string; code: string; label: string };
  type Favorite = {
    id: string;
    propertyId: string;
    locale: Locale;
    label: string;
    topicIds: string[];
    createdAt: string;
    stale: boolean;
    topicLabels: string[];
  };
  type EmailIssue = { code: string; topicKeys: string[]; fields: string[] };
  type EmailDraft = {
    subject: string;
    html: string;
    text: string;
    missingFields: string[];
    warnings: string[];
    revisions: {
      template: { id: string; revision: number } | null;
      topics: Array<{ id: string; revision: number; topicKey: string }>;
      services: Array<{ id: string; revision: number }>;
    };
    ready: boolean;
  };
  type ContextField = { name: string; label: string; type: "number" | "text" | "date" | "amount" };
  type ServiceSelection = { serviceCodeId: string; quantity: number };

  const defaultAsOf = () => {
    const today = new Date();
    const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60_000);
    return localDate.toISOString().slice(0, 10);
  };
  const issueMessages: Record<string, string> = {
    MISSING_CONTEXT: "Add the required booking details before generating this draft.",
    POLICY_NOT_APPLICABLE: "A selected policy does not apply to these details.",
    INVALID_POLICY: "A selected policy needs review before it can be used.",
    INVALID_TOPIC_PLACEHOLDER: "A selected topic contains a field this composer cannot use.",
    POLICY_CONFLICT: "The selected policies require conflicting details.",
    EMPLOYEE_PRICE_NOT_ALLOWED: "An employee-entered amount is not allowed by the selected approved policy.",
    UNUSED_VARIABLE: "Remove the entered amount or select the approved topic that uses it.",
    PROPERTY_UNAVAILABLE: "Choose an active property from the approved list.",
    TOPIC_UNAVAILABLE: "A selected topic has no approved revision for this language and date.",
    EMAIL_TEMPLATE_UNAVAILABLE: "No approved email template is configured for this property and language.",
    CATALOG_RATE_UNAVAILABLE: "One or more selected services have no single approved rate effective on this date.",
    CONTEXT_VALUE_UNAVAILABLE: "Choose a value from the current property catalog.",
    REQUIRED_TEMPLATE_CONTEXT: "Complete the required fields for the approved email template.",
  };
  const fieldLabels: Record<string, string> = {
    childAge: "Child age",
    guestCount: "Guest count",
    propertyCode: "Property code",
    roomCode: "Room code",
    serviceCode: "Service code",
    bookingChannel: "Booking channel",
    paymentMethod: "Payment method",
    checkIn: "Check-in date",
    checkOut: "Check-out date",
    employeeEnteredPriceVnd: "Employee-entered amount (VND)",
  };

  let { userId }: { userId: string } = $props();
  let properties = $state<Property[]>([]);
  let propertiesLoading = $state(true);
  let propertiesError = $state("");
  let propertyId = $state("");
  let locale = $state<Locale>("en");
  let asOf = $state(defaultAsOf());
  let generationRequestId = 0;
  let approvedTopics = $state<ApprovedTopic[]>([]);
  let scopeLoading = $state(false);
  let scopeError = $state("");
  let emailConfigured = $state(false);
  let services = $state<CatalogService[]>([]);
  let rooms = $state<CatalogRoom[]>([]);
  let favorites = $state<Favorite[]>([]);
  let favoritesError = $state("");
  let searchText = $state("");
  let searchLoading = $state(false);
  let searchPerformed = $state(false);
  let searchResults = $state<SearchResult[]>([]);
  let selectedIndex = $state(-1);
  let selectedTopics = $state<ApprovedTopic[]>([]);
  let guestName = $state("");
  let variableDraft = $state<Record<string, string>>({});
  let serviceToAdd = $state("");
  let serviceQuantity = $state("1");
  let selectedServices = $state<ServiceSelection[]>([]);
  let draft = $state<EmailDraft | null>(null);
  let draftSubject = $state("");
  let draftBody = $state("");
  let issues = $state<EmailIssue[]>([]);
  let generateBusy = $state(false);
  let generateError = $state("");
  let clipboardBusy = $state(false);
  let clipboardStatus = $state("");
  let favoriteLabel = $state("");
  let favoriteFormOpen = $state(false);
  let favoriteBusy = $state(false);
  let favoriteMessage = $state("");
  let favoriteLoading = $state(false);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchController: AbortController | undefined;
  let scopeRequest = 0;

  const hasProperty = $derived(Boolean(propertyId));
  const canGenerate = $derived(Boolean(
    propertyId
    && emailConfigured
    && approvedTopics.length > 0
    && selectedTopics.length > 0
    && !propertiesLoading
    && !scopeLoading
    && !generateBusy,
  ));
  const canCopyEmailPreview = $derived(Boolean(draft?.ready && !generateBusy && !clipboardBusy));
  const canCopyEmailSubject = $derived(Boolean(canCopyEmailPreview && draftSubject.trim()));
  const canCopyEmailBody = $derived(Boolean(canCopyEmailPreview && draftBody.trim()));

  onMount(() => {
    void loadProperties();
    return () => {
      if (searchTimer) clearTimeout(searchTimer);
      searchController?.abort();
    };
  });

  async function loadProperties() {
    propertiesLoading = true;
    propertiesError = "";
    try {
      const response = await fetch("/api/kb/properties", { credentials: "same-origin", headers: { accept: "application/json" } });
      if (!response.ok) throw new Error("properties-unavailable");
      const result = await response.json() as { items: Property[] };
      properties = result.items;
      propertyId = preferredWorkspaceProperty(properties, userId, propertyId);
      locale = preferredWorkspaceLocale(userId, locale);
      if (propertyId) await loadScopeData();
    } catch {
      propertiesError = "Properties could not be loaded. Check the connection and retry.";
    } finally {
      propertiesLoading = false;
    }
  }

  function resetComposer() {
    generationRequestId += 1;
    generateBusy = false;
    selectedTopics = [];
    selectedServices = [];
    serviceToAdd = "";
    serviceQuantity = "1";
    variableDraft = {};
    guestName = "";
    searchText = "";
    searchResults = [];
    searchPerformed = false;
    searchLoading = false;
    selectedIndex = -1;
    draft = null;
    draftSubject = "";
    draftBody = "";
    issues = [];
    generateError = "";
    clipboardStatus = "";
    favoriteMessage = "";
    favoriteFormOpen = false;
    if (searchTimer) clearTimeout(searchTimer);
    searchController?.abort();
  }

  function invalidateEmailPreview() {
    generationRequestId += 1;
    generateBusy = false;
    draft = null;
    draftSubject = "";
    draftBody = "";
    clipboardStatus = "";
  }

  function scopeChanged() {
    resetComposer();
    if (propertyId) void loadScopeData();
    else {
      approvedTopics = [];
      emailConfigured = false;
      services = [];
      rooms = [];
      favorites = [];
      scopeError = "";
    }
  }

  async function fetchApprovedTopics(property: string, language: Locale, date: string): Promise<ApprovedTopic[]> {
    const firstParams = new URLSearchParams({ propertyId: property, locale: language, asOf: date, page: "1", limit: "100" });
    const firstResponse = await fetch(`/api/kb/topics?${firstParams}`, { credentials: "same-origin", headers: { accept: "application/json" } });
    if (!firstResponse.ok) throw new Error("topics-unavailable");
    const first = await firstResponse.json() as { items: ApprovedTopic[]; total: number; limit: number };
    const items = [...first.items];
    const pageCount = Math.ceil(first.total / first.limit);
    for (let page = 2; page <= pageCount; page += 1) {
      const params = new URLSearchParams({ propertyId: property, locale: language, asOf: date, page: String(page), limit: "100" });
      const response = await fetch(`/api/kb/topics?${params}`, { credentials: "same-origin", headers: { accept: "application/json" } });
      if (!response.ok) throw new Error("topics-unavailable");
      const result = await response.json() as { items: ApprovedTopic[] };
      items.push(...result.items);
    }
    return items;
  }

  async function loadScopeData() {
    if (!propertyId) return;
    const request = ++scopeRequest;
    const property = propertyId;
    const language = locale;
    const date = asOf;
    scopeLoading = true;
    scopeError = "";
    favoritesError = "";
    favoriteLoading = true;
    try {
      const [topics, templateResponse, serviceResponse, roomResponse, favoriteResponse] = await Promise.all([
        fetchApprovedTopics(property, language, date),
        fetch(`/api/templates?${new URLSearchParams({ propertyId: property, kind: "EMAIL", locale: language })}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
        fetch(`/api/catalog/services?${new URLSearchParams({ propertyId: property, locale: language, asOf: date })}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
        fetch(`/api/catalog/rooms?${new URLSearchParams({ propertyId: property, locale: language })}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
        fetch(`/api/me/favorites?${new URLSearchParams({ propertyId: property, locale: language })}`, { credentials: "same-origin", headers: { accept: "application/json" } }),
      ]);
      if (request !== scopeRequest) return;
      if (!templateResponse.ok || !serviceResponse.ok || !roomResponse.ok || !favoriteResponse.ok) {
        throw new Error("composer-scope-unavailable");
      }
      const [templateResult, serviceResult, roomResult, favoriteResult] = await Promise.all([
        templateResponse.json() as Promise<{ configured: boolean }> ,
        serviceResponse.json() as Promise<{ items: CatalogService[] }>,
        roomResponse.json() as Promise<{ items: CatalogRoom[] }>,
        favoriteResponse.json() as Promise<{ items: Array<Omit<Favorite, "stale" | "topicLabels">> }>,
      ]);
      if (request !== scopeRequest) return;
      approvedTopics = topics;
      emailConfigured = templateResult.configured;
      services = serviceResult.items;
      rooms = roomResult.items;
      const topicsById = new Map(topics.map((topic) => [topic.topicId, topic]));
      favorites = favoriteResult.items.map((favorite) => {
        const selected = favorite.topicIds.map((id) => topicsById.get(id));
        return {
          ...favorite,
          stale: selected.some((topic) => topic === undefined),
          topicLabels: selected.filter((topic): topic is ApprovedTopic => topic !== undefined).map((topic) => topic.label),
        };
      });
    } catch {
      if (request === scopeRequest) {
        scopeError = "Approved email sources could not be loaded. Retry or check the property setup.";
        approvedTopics = [];
        emailConfigured = false;
        services = [];
        rooms = [];
        favorites = [];
        favoritesError = "Favorites could not be loaded.";
      }
    } finally {
      if (request === scopeRequest) {
        scopeLoading = false;
        favoriteLoading = false;
      }
    }
  }

  function scheduleSearch() {
    if (searchTimer) clearTimeout(searchTimer);
    searchController?.abort();
    searchResults = [];
    selectedIndex = -1;
    searchPerformed = false;
    generateError = "";
    const query = searchText.trim();
    if (!propertyId || !query || query.length < 2) {
      searchLoading = false;
      return;
    }
    searchLoading = true;
    searchTimer = setTimeout(() => void runSearch(query), 200);
  }

  async function runSearch(query: string) {
    const controller = new AbortController();
    searchController = controller;
    try {
      const params = new URLSearchParams({ q: query, propertyId, locale, asOf, page: "1", limit: "30" });
      const response = await fetch(`/api/kb/search?${params}`, {
        credentials: "same-origin",
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("search-unavailable");
      const result = await response.json() as { items: SearchResult[] };
      if (controller.signal.aborted) return;
      searchResults = result.items.filter((item) => item.targetType === "TOPIC");
      searchPerformed = true;
      selectedIndex = -1;
    } catch {
      if (!controller.signal.aborted) {
        searchResults = [];
        searchPerformed = true;
        generateError = "Approved topics could not be searched. Try again.";
      }
    } finally {
      if (!controller.signal.aborted) searchLoading = false;
    }
  }

  function handleSearchKeydown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" && searchResults.length > 0) {
      event.preventDefault();
      selectedIndex = selectedIndex < searchResults.length - 1 ? selectedIndex + 1 : 0;
    } else if (event.key === "ArrowUp" && searchResults.length > 0) {
      event.preventDefault();
      selectedIndex = selectedIndex > 0 ? selectedIndex - 1 : searchResults.length - 1;
    } else if (event.key === "Enter" && selectedIndex >= 0 && searchResults[selectedIndex]) {
      event.preventDefault();
      addSearchResult(searchResults[selectedIndex]!);
    } else if (event.key === "Escape") {
      searchResults = [];
      selectedIndex = -1;
    }
  }

  function addSearchResult(result: SearchResult) {
    if (!result.topicId || !result.topicKey) return;
    const topic = approvedTopics.find((item) => item.topicId === result.topicId && item.topicKey === result.topicKey);
    if (!topic || selectedTopics.some((item) => item.topicKey === topic.topicKey)) {
      searchText = "";
      searchResults = [];
      searchPerformed = false;
      return;
    }
    selectedTopics = [...selectedTopics, topic];
    invalidateEmailPreview();
    issues = [];
    searchText = "";
    searchResults = [];
    searchPerformed = false;
    selectedIndex = -1;
  }

  function removeTopic(topicKey: string) {
    selectedTopics = selectedTopics.filter((topic) => topic.topicKey !== topicKey);
    invalidateEmailPreview();
    issues = [];
  }

  function parseConditions(value: unknown): {
    childAge?: { min?: number; max?: number };
    guestCount?: { min?: number; max?: number };
    applicableWhen?: Array<{ field: string; equals: string }>;
  } {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    return value as {
      childAge?: { min?: number; max?: number };
      guestCount?: { min?: number; max?: number };
      applicableWhen?: Array<{ field: string; equals: string }>;
    };
  }

  function placeholderFields(source: string): string[] {
    return [...source.matchAll(/\{\{\s*([A-Za-z][A-Za-z0-9]*)\s*\}\}/g)].map((match) => match[1] ?? "");
  }

  function requiredContextFields(): ContextField[] {
    const names: string[] = [];
    const addName = (name: string) => {
      if (!names.includes(name)) names.push(name);
    };
    for (const topic of selectedTopics) {
      const conditions = parseConditions(topic.conditions);
      if (conditions.childAge) addName("childAge");
      if (conditions.guestCount) addName("guestCount");
      for (const condition of conditions.applicableWhen ?? []) addName(condition.field);
      for (const field of placeholderFields(topic.body)) addName(field);
    }
    if (names.includes("nights")) {
      addName("checkIn");
      addName("checkOut");
      names.splice(names.indexOf("nights"), 1);
    }
    for (const field of ["guestName", "propertyCode", "serviceItems", "serviceCode"]) {
      const index = names.indexOf(field);
      if (index !== -1) names.splice(index, 1);
    }
    const orderedFields = ["childAge", "guestCount", "roomCode", "bookingChannel", "paymentMethod", "checkIn", "checkOut", "employeeEnteredPriceVnd"];
    return orderedFields.filter((name) => names.includes(name)).map((name) => ({
      name,
      label: fieldLabels[name] ?? name,
      type: name === "childAge" || name === "guestCount" ? "number"
        : name === "checkIn" || name === "checkOut" ? "date"
          : name === "employeeEnteredPriceVnd" ? "amount" : "text",
    }));
  }

  function addService() {
    if (!serviceToAdd || selectedServices.some((item) => item.serviceCodeId === serviceToAdd)) return;
    const quantity = Number(serviceQuantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return;
    selectedServices = [...selectedServices, { serviceCodeId: serviceToAdd, quantity }];
    invalidateEmailPreview();
    serviceToAdd = "";
    serviceQuantity = "1";
  }

  function removeService(serviceCodeId: string) {
    selectedServices = selectedServices.filter((item) => item.serviceCodeId !== serviceCodeId);
    invalidateEmailPreview();
  }

  function buildVariables(): Record<string, unknown> {
    const variables: Record<string, unknown> = {
      serviceItems: selectedServices.map((item) => ({ ...item })),
    };
    for (const field of requiredContextFields()) {
      const value = variableDraft[field.name]?.trim();
      if (!value) continue;
      if (field.type === "number") {
        const number = Number(value);
        if (Number.isInteger(number)) variables[field.name] = number;
      } else {
        variables[field.name] = value;
      }
    }
    return variables;
  }

  async function generatePreview() {
    if (!canGenerate) return;
    const requestId = ++generationRequestId;
    generateBusy = true;
    generateError = "";
    clipboardStatus = "";
    issues = [];
    draft = null;
    draftSubject = "";
    draftBody = "";
    const variables = buildVariables();
    if ((variables.checkIn === undefined) !== (variables.checkOut === undefined)) {
      issues = [{ code: "MISSING_CONTEXT", topicKeys: selectedTopics.map((topic) => topic.topicKey), fields: ["checkIn", "checkOut"] }];
      generateBusy = false;
      return;
    }
    try {
      const response = await fetch("/api/email/generate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          propertyId,
          locale,
          asOf,
          topicKeys: selectedTopics.map((topic) => topic.topicKey),
          variables,
          ...(guestName.trim() ? { guestName: guestName.trim() } : {}),
        }),
      });
      const result = await response.json() as { draft?: EmailDraft; issues?: EmailIssue[]; requestId?: string };
      if (requestId !== generationRequestId) return;
      if (response.ok && result.draft) {
        draft = result.draft;
        draftSubject = result.draft.subject;
        draftBody = result.draft.text;
        issues = result.issues ?? [];
      } else if (response.status === 422 && result.draft) {
        draft = result.draft;
        issues = result.issues ?? [];
      } else {
        generateError = "A preview could not be generated. Check the selected sources and try again.";
      }
    } catch {
      if (requestId === generationRequestId) {
        generateError = "A preview could not be generated. Check the connection and try again.";
      }
    } finally {
      if (requestId === generationRequestId) generateBusy = false;
    }
  }

  function selectEmailPreviewField(fieldId: string) {
    const field = document.getElementById(fieldId);
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.focus();
      field.select();
    }
  }

  async function copyEmailSubject() {
    if (!canCopyEmailSubject) return;
    clipboardBusy = true;
    clipboardStatus = "";
    try {
      const result = await copyOutlookSubject(draftSubject);
      clipboardStatus = result === "text" ? "Email subject copied as plain text." : "Automatic copy failed. The email subject is selected; copy it manually.";
      if (result === "manual") selectEmailPreviewField("email-preview-subject");
    } catch {
      clipboardStatus = "Automatic copy failed. The email subject is selected; copy it manually.";
      selectEmailPreviewField("email-preview-subject");
    } finally {
      clipboardBusy = false;
    }
  }

  async function copyEmailBody() {
    if (!canCopyEmailBody || !draft) return;
    clipboardBusy = true;
    clipboardStatus = "";
    const html = draftBody === draft.text ? draft.html : plainTextToSafeHtml(draftBody);
    try {
      const result = await copyOutlookBody(html, draftBody);
      clipboardStatus = result === "html"
        ? "Email body copied as HTML for Outlook."
        : result === "text"
          ? "Email body copied as plain text."
          : "Automatic copy failed. The email body is selected; copy it manually.";
      if (result === "manual") selectEmailPreviewField("email-preview-body");
    } catch {
      clipboardStatus = "Automatic copy failed. The email body is selected; copy it manually.";
      selectEmailPreviewField("email-preview-body");
    } finally {
      clipboardBusy = false;
    }
  }

  function useFavorite(favorite: Favorite) {
    if (favorite.stale) return;
    const topicsById = new Map(approvedTopics.map((topic) => [topic.topicId, topic]));
    const resolved = favorite.topicIds.map((id) => topicsById.get(id));
    if (resolved.some((topic) => topic === undefined)) {
      favorites = favorites.map((item) => item.id === favorite.id ? { ...item, stale: true } : item);
      favoriteMessage = "This favorite needs review because one or more topics are no longer approved for this date.";
      return;
    }
    selectedTopics = resolved.filter((topic): topic is ApprovedTopic => topic !== undefined);
    invalidateEmailPreview();
    issues = [];
    variableDraft = {};
    selectedServices = [];
    guestName = "";
    favoriteMessage = "Current approved topic revisions were loaded from this favorite.";
  }

  async function saveFavorite() {
    if (!propertyId || selectedTopics.length === 0 || !favoriteLabel.trim()) return;
    favoriteBusy = true;
    favoritesError = "";
    favoriteMessage = "";
    try {
      const response = await fetch("/api/me/favorites", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          label: favoriteLabel.trim(),
          propertyId,
          locale,
          topicIds: selectedTopics.map((topic) => topic.topicId),
        }),
      });
      if (!response.ok) throw new Error("favorite-save-failed");
      favoriteLabel = "";
      favoriteFormOpen = false;
      favoriteMessage = "Favorite saved. It contains the topic selection only.";
      await loadScopeData();
    } catch {
      favoritesError = "Favorite could not be saved. Try again.";
    } finally {
      favoriteBusy = false;
    }
  }

  async function deleteFavorite(favorite: Favorite) {
    favoritesError = "";
    try {
      const response = await fetch(`/api/me/favorites/${encodeURIComponent(favorite.id)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error("favorite-delete-failed");
      favorites = favorites.filter((item) => item.id !== favorite.id);
    } catch {
      favoritesError = "Favorite could not be removed. Try again.";
    }
  }

  function issueMessage(issue: EmailIssue) {
    return issueMessages[issue.code] ?? "The selected details need review before generation.";
  }
</script>

<main class="main-content email-content">
  <div class="page-heading">
    <div>
      <p class="eyebrow">Reservation tools</p>
      <h1>Smart Email Composer</h1>
      <p class="page-description">Build an editable email from approved topics, the current property template, and effective Catalog details.</p>
      {#if propertyId}
        <p class="page-description" role="status" aria-label="Current email scope" data-testid="email-scope">
          {properties.find((entry) => entry.id === propertyId)?.name ?? "Selected property"}
          {#if properties.find((entry) => entry.id === propertyId)?.code} · {properties.find((entry) => entry.id === propertyId)?.code}{/if}
          · {locale === "en" ? "English" : "Tiếng Việt"} · {asOf}
        </p>
      {/if}
    </div>
  </div>

  <div class="email-workbench">
    <section class="panel email-source-panel" aria-labelledby="email-source-heading">
      <div class="panel-heading">
        <div class="panel-title-group">
          <span class="panel-icon" aria-hidden="true"><Search size={17} /></span>
          <div><h2 id="email-source-heading">Approved sources</h2><p>Choose a property and explicitly select current topics.</p></div>
        </div>
        {#if propertyId && emailConfigured}<span class="email-configured"><Check size={13} aria-hidden="true" />Configured</span>{/if}
      </div>

      {#if propertiesLoading}
        <div class="email-state" role="status">Loading properties…</div>
      {:else if propertiesError}
        <div class="email-state email-state-error" role="alert"><AlertCircle size={16} aria-hidden="true" /><span>{propertiesError}</span><button class="button button-secondary" type="button" onclick={() => void loadProperties()}>Retry loading properties</button></div>
      {:else if properties.length === 0}
        <div class="email-state" role="status" data-testid="email-properties-empty"><Mail size={20} aria-hidden="true" /><h3>No properties are configured</h3><p>An administrator must add an approved property before email drafts can be prepared.</p></div>
      {:else}
        <div class="email-source-body">
          <div class="email-scope-grid">
            <div class="field-group"><label for="email-property">Property</label><select id="email-property" bind:value={propertyId} onchange={scopeChanged}><option value="">Choose a property</option>{#each properties as property (property.id)}<option value={property.id}>{property.code} — {property.name}</option>{/each}</select></div>
            <div class="field-group"><label for="email-locale">Language</label><select id="email-locale" bind:value={locale} onchange={scopeChanged}><option value="vi">Vietnamese</option><option value="en">English</option></select></div>
            <div class="field-group email-date-field"><label for="email-as-of">Information effective on</label><input id="email-as-of" type="date" bind:value={asOf} onchange={scopeChanged} /></div>
          </div>

          {#if scopeError}
            <div class="email-inline-error" role="alert">{scopeError}<button class="button button-secondary" type="button" onclick={() => void loadScopeData()}>Retry</button></div>
          {:else if !hasProperty}
            <div class="email-inline-state" role="status">Choose a property to load its approved topics, template, Catalog rates, and your favorites.</div>
          {:else if scopeLoading}
            <div class="email-inline-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading approved sources…</div>
          {:else}
            {#if !emailConfigured}<div class="email-inline-warning" role="status" data-testid="email-template-unconfigured">No approved email template is configured for this property and language. Generation is unavailable.</div>{/if}
            {#if approvedTopics.length === 0}
              <div class="email-inline-state" role="status" data-testid="email-topic-empty"><FileText size={17} aria-hidden="true" />No approved topics are configured for this property and language.</div>
            {:else}
              <div class="email-search-group">
                <label for="email-topic-search">Search approved topics</label>
                <div class="email-search-input"><Search size={16} aria-hidden="true" /><input id="email-topic-search" value={searchText} oninput={(event) => { searchText = (event.currentTarget as HTMLInputElement).value; scheduleSearch(); }} onkeydown={handleSearchKeydown} autocomplete="off" aria-autocomplete="list" aria-expanded={searchResults.length > 0} aria-controls="email-topic-results" placeholder="Search by topic code or approved alias" disabled={scopeLoading} />{#if searchLoading}<span class="spinner" aria-hidden="true"></span>{/if}</div>
                {#if searchResults.length > 0}
                  <div class="email-search-results" id="email-topic-results" role="listbox" aria-label="Approved topic matches">
                    {#each searchResults as result, index (`${result.topicId}-${result.revisionId}`)}
                      <button class="email-search-result" class:is-active={index === selectedIndex} type="button" role="option" aria-selected={index === selectedIndex} onclick={() => addSearchResult(result)}>
                        <span><strong>{result.label}</strong><small>{result.topicKey ?? result.key}</small></span>
                        <span class="email-match-type">{result.matchType === "ALIAS" ? `Alias · ${result.matchingAlias}` : result.matchType === "FUZZY" ? "Possible match · choose to add" : "Topic code"}</span>
                      </button>
                    {/each}
                  </div>
                {:else if searchPerformed}
                  <div class="email-search-empty" role="status">No approved topic matched this search.</div>
                {/if}
              </div>
            {/if}

            <section class="email-selected-section" aria-labelledby="email-selected-heading">
              <div class="email-subsection-heading"><h3 id="email-selected-heading">Selected topics</h3><span>{selectedTopics.length} / 20</span></div>
              {#if selectedTopics.length === 0}
                <div class="email-selected-empty" data-testid="email-selected-topics">No topics selected</div>
              {:else}
                <ol class="email-topic-chips" data-testid="email-selected-topics">
                  {#each selectedTopics as topic, index (topic.topicId)}
                    <li class="email-topic-chip"><span class="email-topic-position">{index + 1}</span><span><strong>{topic.topicKey}</strong><small>{topic.label} · revision {topic.revision}</small></span><button type="button" aria-label={`Remove ${topic.topicKey}`} onclick={() => removeTopic(topic.topicKey)}><X size={15} aria-hidden="true" /></button></li>
                  {/each}
                </ol>
              {/if}
            </section>

            {#if selectedTopics.length > 0}
              <section class="email-context-section" aria-labelledby="email-context-heading">
                <div class="email-subsection-heading"><h3 id="email-context-heading">Booking details</h3><span>Only fields required by selected topics</span></div>
                <div class="email-context-grid">
                  <div class="field-group"><label for="email-guest-name">Guest name</label><input id="email-guest-name" value={guestName} maxlength="200" autocomplete="off" oninput={(event) => { guestName = event.currentTarget.value; invalidateEmailPreview(); }} /></div>
                  {#each requiredContextFields() as field (field.name)}
                    {#if field.name === "roomCode"}
                      <div class="field-group"><label for="context-roomCode">{field.label}</label><select id="context-roomCode" bind:value={variableDraft[field.name]} onchange={invalidateEmailPreview}><option value="">Choose a current room</option>{#each rooms as room (room.id)}<option value={room.code}>{room.code} — {room.label}</option>{/each}</select></div>
                    {:else}
                      <div class="field-group"><label for={`context-${field.name}`}>{field.label}</label><input id={`context-${field.name}`} type={field.type === "amount" ? "text" : field.type} inputmode={field.type === "amount" ? "numeric" : undefined} min={field.type === "number" ? (field.name === "guestCount" ? 1 : 0) : undefined} max={field.name === "guestCount" ? 100 : field.name === "childAge" ? 120 : undefined} maxlength={field.type === "text" ? 120 : undefined} pattern={field.type === "amount" ? "0|[1-9][0-9]{0,12}" : undefined} value={variableDraft[field.name] ?? ""} oninput={(event) => { variableDraft[field.name] = (event.currentTarget as HTMLInputElement).value; invalidateEmailPreview(); }} /></div>
                    {/if}
                  {/each}
                </div>
              </section>
            {/if}

            <section class="email-services-section" aria-labelledby="email-services-heading">
              <div class="email-subsection-heading"><h3 id="email-services-heading">Optional Catalog services</h3><span>Current approved rates only</span></div>
              {#if services.length === 0}
                <div class="email-selected-empty">No active Catalog services are configured for this property.</div>
              {:else}
                <div class="email-service-controls">
                  <div class="field-group"><label for="email-service-select">Service</label><select id="email-service-select" bind:value={serviceToAdd}><option value="">Choose a service with an effective rate</option>{#each services as service (service.id)}<option value={service.id} disabled={service.rateState !== "effective" || !service.rate}>{service.code} — {service.label}{service.rateState === "effective" && service.rate ? ` · ${service.rate.amountVnd} VND / ${service.rate.unit}` : " · unavailable"}</option>{/each}</select></div>
                  <div class="field-group email-quantity-field"><label for="email-service-quantity">Quantity</label><input id="email-service-quantity" type="number" min="1" max="1000" bind:value={serviceQuantity} oninput={invalidateEmailPreview} /></div>
                  <button class="button button-secondary" type="button" onclick={addService} disabled={!serviceToAdd || selectedServices.some((item) => item.serviceCodeId === serviceToAdd)}><Plus size={14} aria-hidden="true" />Add service</button>
                </div>
                {#if selectedServices.length > 0}<ul class="email-service-list">{#each selectedServices as selected (selected.serviceCodeId)}{@const service = services.find((item) => item.id === selected.serviceCodeId)}<li><span>{service?.code} — {service?.label} · {service?.rate?.amountVnd} VND / {service?.rate?.unit} · quantity {selected.quantity}</span><button type="button" aria-label={`Remove ${service?.code ?? "service"}`} onclick={() => removeService(selected.serviceCodeId)}><X size={14} aria-hidden="true" /></button></li>{/each}</ul>{/if}
              {/if}
            </section>

            <div class="email-form-actions">
              <button class="button button-primary" type="button" onclick={() => void generatePreview()} disabled={!canGenerate}><Mail size={15} aria-hidden="true" />{generateBusy ? "Generating…" : "Generate preview"}</button>
              {#if selectedTopics.length > 0}
                {#if favoriteFormOpen}
                  <div class="email-favorite-create"><label for="email-favorite-label">Favorite name</label><input id="email-favorite-label" bind:value={favoriteLabel} maxlength="120" placeholder="Name this topic selection" /><button class="button button-secondary" type="button" onclick={() => void saveFavorite()} disabled={!favoriteLabel.trim() || favoriteBusy}>{favoriteBusy ? "Saving…" : "Save favorite"}</button></div>
                {:else}<button class="button button-secondary" type="button" onclick={() => favoriteFormOpen = true}><Heart size={15} aria-hidden="true" />Save selection</button>{/if}
              {/if}
            </div>
            {#if generateError}<p class="email-inline-error" role="alert">{generateError}</p>{/if}
            {#if issues.length > 0}<div class="email-issues" role="alert" aria-label="Generation issues">{#each issues as issue, index (`${issue.code}-${index}`)}<div class="email-issue"><AlertCircle size={15} aria-hidden="true" /><span>{issueMessage(issue)}{#if issue.fields.length > 0}<small>Fields: {issue.fields.map((field) => fieldLabels[field] ?? field).join(", ")}</small>{/if}</span></div>{/each}</div>{/if}
            {#if favoriteMessage}<p class="email-inline-success" role="status">{favoriteMessage}</p>{/if}
            {#if favoritesError}<p class="email-inline-error" role="alert">{favoritesError}</p>{/if}
          {/if}
        </div>
      {/if}
    </section>

    <section class="panel email-preview-panel" aria-labelledby="email-preview-heading">
      <div class="panel-heading">
        <div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><FileText size={17} /></span><div><h2 id="email-preview-heading">Email preview</h2><p>Generated content is held in this page only until you leave.</p></div></div>
        {#if draft?.ready}<span class="email-configured"><Check size={13} aria-hidden="true" />Ready</span>{/if}
      </div>
      {#if generateBusy}
        <div class="email-preview-state" role="status"><span class="spinner spinner-large" aria-hidden="true"></span><p>Resolving approved content…</p></div>
      {:else if draft?.ready}
        <div class="email-preview-editor">
          <div class="field-group"><label for="email-preview-subject">Email subject (editable)</label><input id="email-preview-subject" bind:value={draftSubject} maxlength="500" /></div>
          <div class="field-group email-body-editor"><label for="email-preview-body">Email body (editable)</label><textarea id="email-preview-body" bind:value={draftBody} rows="14"></textarea></div>
          {#if draft.warnings.length > 0}<div class="email-inline-warning" role="status">{#each draft.warnings as warning, index (`${warning}-${index}`)}<span>{warning === "SIGNATURE_NOT_CONFIGURED" ? "Your personal signature is not configured." : warning}</span>{/each}</div>{/if}
          <div class="email-revision-list" aria-label="Source revisions"><strong>Sources</strong><span>Email template · revision {draft.revisions.template?.revision}</span>{#each draft.revisions.topics as topic (topic.id)}<span>{topic.topicKey} · revision {topic.revision}</span>{/each}{#each draft.revisions.services as service (service.id)}<span>Catalog rate · revision {service.revision}</span>{/each}</div>
          <div class="email-preview-actions">
            <button class="button button-secondary" type="button" onclick={() => void copyEmailSubject()} disabled={!canCopyEmailSubject}>{clipboardBusy ? "Copying…" : "Copy subject"}</button>
            <button class="button button-primary" type="button" onclick={() => void copyEmailBody()} disabled={!canCopyEmailBody}>{clipboardBusy ? "Copying…" : "Copy body to Outlook"}</button>
          </div>
          {#if clipboardStatus}<p class="email-inline-success" role="status" aria-label="Clipboard status">{clipboardStatus}</p>{/if}
        </div>
      {:else if draft && !draft.ready}
        <div class="email-preview-state email-preview-blocked" role="status"><span class="empty-state-icon" aria-hidden="true"><AlertCircle size={19} /></span><h3>Draft needs more information</h3><p>Resolve the issues in Approved sources before a preview can be shown.</p><button class="button button-secondary" type="button" onclick={() => { draft = null; issues = []; }}>Review details</button></div>
      {:else}
        <div class="email-preview-state" role="status"><span class="empty-state-icon" aria-hidden="true"><Mail size={20} /></span><h3>No draft to preview</h3><p>Choose a property, select approved topics, and generate a preview.</p><div class="email-preview-actions"><button class="button button-secondary" type="button" disabled>Copy subject</button><button class="button button-primary" type="button" disabled>Copy body to Outlook</button></div></div>
      {/if}
    </section>
  </div>

  <section class="panel email-favorites-panel" aria-labelledby="email-favorites-heading">
    <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><Heart size={17} /></span><div><h2 id="email-favorites-heading">My favorites</h2><p>Favorites store the property, language, label, and topic IDs. Current revisions are always loaded again.</p></div></div>{#if propertyId}<button class="button button-secondary" type="button" onclick={() => void loadScopeData()} disabled={scopeLoading}><RefreshCw size={14} aria-hidden="true" />Refresh</button>{/if}</div>
    {#if !propertyId}<div class="email-favorite-empty" role="status">Choose a property and language to view your saved selections.</div>
    {:else if favoriteLoading || scopeLoading}<div class="email-favorite-empty" role="status">Loading favorites…</div>
    {:else if favorites.length === 0}<div class="email-favorite-empty" role="status">No favorites have been saved for this property and language.</div>
    {:else}<div class="email-favorite-list">{#each favorites as favorite (favorite.id)}<article class="email-favorite" data-testid="email-favorite"><div class="email-favorite-details"><strong>{favorite.label}</strong><span>{favorite.topicIds.length} {favorite.topicIds.length === 1 ? "topic" : "topics"} · {favorite.locale === "vi" ? "Vietnamese" : "English"}</span><small>{favorite.stale ? "Needs review" : favorite.topicLabels.join(" · ")}</small></div><div class="email-favorite-actions"><button class="button button-secondary" type="button" onclick={() => useFavorite(favorite)} disabled={favorite.stale} aria-label="Use favorite">Use favorite</button><button class="icon-button" type="button" onclick={() => void deleteFavorite(favorite)} aria-label={`Remove favorite ${favorite.label}`}><X size={15} aria-hidden="true" /></button></div></article>{/each}</div>{/if}
  </section>
</main>
