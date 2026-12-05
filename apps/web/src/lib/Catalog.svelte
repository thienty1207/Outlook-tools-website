<script lang="ts">
  import { Check, ChevronDown, CircleAlert, DoorOpen, RefreshCw, ShieldCheck, Tags } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { preferredWorkspaceLocale, preferredWorkspaceProperty } from "./workspace-preferences";

  type Role = "user" | "editor" | "admin";
  type Locale = "vi" | "en";
  type Property = { id: string; code: string; name: string };
  type Room = { id: string; propertyId: string; code: string; label: string; active: boolean; aliases: string[] };
  type Service = { id: string; propertyId: string; code: string; label: string; active: boolean; aliases?: string[] };
  type Rate = {
    id: string;
    revision: number;
    amountVnd: string;
    unit: "PER_NIGHT" | "PER_PERSON" | "PER_STAY";
    includedText: string | null;
    policyReference: string | null;
    effectiveFrom: string;
    effectiveTo: string | null;
    status: "DRAFT" | "APPROVED" | "RETIRED";
    serviceCode: string;
    serviceLabel: string;
    approval: { actorName: string | null; occurredAt: string | null; reason: string | null } | null;
    retirement: { actorName: string | null; occurredAt: string | null; reason: string | null } | null;
  };
  type PublicService = Service & {
    rateState: "effective" | "missing" | "conflict";
    rate: null | {
      id: string;
      amountVnd: string;
      unit: Rate["unit"];
      includedText: string | null;
      policyReference: string | null;
      effectiveFrom: string;
      effectiveTo: string | null;
    };
  };

  let { role, userId }: { role: Role; userId: string } = $props();
  const canEditRates = $derived(role === "editor" || role === "admin");
  const isAdmin = $derived(role === "admin");

  let properties = $state<Property[]>([]);
  let propertiesLoading = $state(true);
  let selectedPropertyId = $state("");
  let locale = $state<Locale>("vi");
  let rooms = $state<Room[]>([]);
  let adminRooms = $state<Room[]>([]);
  let services = $state<Service[]>([]);
  let adminServices = $state<Service[]>([]);
  let revisions = $state<Rate[]>([]);
  let ratePage = $state(1);
  let rateTotal = $state(0);
  let ratesLoadingMore = $state(false);
  let catalogLoading = $state(false);
  let catalogError = $state("");
  let catalogMessage = $state("");
  let busyAction = $state("");

  let queryMode = $state<"date" | "stay">("date");
  let rateDate = $state("");
  let stayFrom = $state("");
  let stayTo = $state("");
  let lookupState = $state<"idle" | "loading" | "loaded" | "error">("idle");
  let publicServices = $state<PublicService[]>([]);
  let lookupMessage = $state("");

  let roomCode = $state("");
  let roomNameVi = $state("");
  let roomNameEn = $state("");
  let roomLabelDrafts = $state<Record<string, string>>({});
  let roomAliasDrafts = $state<Record<string, string>>({});
  let serviceCode = $state("");
  let serviceLabelVi = $state("");
  let serviceLabelEn = $state("");
  let serviceLabelDrafts = $state<Record<string, string>>({});

  let selectedServiceId = $state("");
  let rateAmount = $state("");
  let rateUnit = $state<Rate["unit"] | "">("");
  let includedText = $state("");
  let policyReference = $state("");
  let effectiveFrom = $state("");
  let effectiveTo = $state("");
  let editingRateId = $state("");
  let approvalReasons = $state<Record<string, string>>({});
  let retirementReasons = $state<Record<string, string>>({});

  onMount(() => void loadProperties());

  async function request<T>(url: string, options?: RequestInit): Promise<T> {
    const response = await fetch(url, {
      ...options,
      credentials: "same-origin",
      headers: { accept: "application/json", ...(options?.body ? { "content-type": "application/json" } : {}), ...options?.headers },
    });
    if (!response.ok) {
      const error = new Error(`catalog-request-${response.status}`);
      throw error;
    }
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  }

  function mutationErrorMessage(error: unknown) {
    if (error instanceof Error && error.message.includes("409")) return "This change conflicts with current catalog records. Review the existing code or approved date range.";
    if (error instanceof Error && error.message.includes("403")) return "Your role cannot make this catalog change.";
    return "The catalog change could not be saved. Check the details and try again.";
  }

  function propertyQuery() {
    return new URLSearchParams({ propertyId: selectedPropertyId, locale });
  }

  async function loadProperties() {
    propertiesLoading = true;
    catalogError = "";
    try {
      const result = await request<{ items: Property[] }>("/api/kb/properties");
      properties = result.items;
      selectedPropertyId = preferredWorkspaceProperty(properties, userId, selectedPropertyId);
      locale = preferredWorkspaceLocale(userId, locale);
      if (selectedPropertyId && !properties.some((property) => property.id === selectedPropertyId)) selectedPropertyId = "";
      if (selectedPropertyId) await loadPropertyCatalog();
    } catch {
      catalogError = "Configured properties could not be loaded. Try again.";
    } finally {
      propertiesLoading = false;
    }
  }

  async function loadPropertyCatalog() {
    if (!selectedPropertyId) {
      rooms = [];
      adminRooms = [];
      services = [];
      adminServices = [];
      revisions = [];
      ratePage = 1;
      rateTotal = 0;
      publicServices = [];
      lookupState = "idle";
      return;
    }
    catalogLoading = true;
    catalogError = "";
    lookupMessage = "";
    ratePage = 1;
    rateTotal = 0;
    try {
      const query = propertyQuery();
      const jobs: Promise<unknown>[] = [
        request<{ items: Room[] }>(`/api/catalog/rooms?${query}`).then((result) => { rooms = result.items; }),
      ];
      if (isAdmin) {
        const adminQuery = `${query}&includeInactive=true`;
        jobs.push(request<{ items: Room[] }>(`/api/admin/rooms?${adminQuery}`).then((result) => {
          adminRooms = result.items;
          for (const room of result.items) {
            roomLabelDrafts[room.id] ??= room.label;
            roomAliasDrafts[room.id] ??= room.aliases.join("\n");
          }
        }));
      } else {
        adminRooms = [];
      }
      if (canEditRates) {
        const serviceQuery = `${query}&includeInactive=true`;
        jobs.push(request<{ items: Service[] }>(`/api/admin/services?${serviceQuery}`).then((result) => {
          adminServices = result.items;
          services = result.items.filter((service) => service.active);
          if (!selectedServiceId || !services.some((service) => service.id === selectedServiceId)) selectedServiceId = services[0]?.id ?? "";
          for (const service of result.items) serviceLabelDrafts[service.id] ??= service.label;
        }));
        jobs.push(request<{ items: Rate[]; page: number; total: number }>(`/api/admin/service-rates?propertyId=${encodeURIComponent(selectedPropertyId)}&limit=100&page=1`).then((result) => {
          revisions = result.items;
          ratePage = result.page;
          rateTotal = result.total;
        }));
      } else {
        adminServices = [];
        revisions = [];
        rateTotal = 0;
      }
      await Promise.all(jobs);
      publicServices = [];
      lookupState = "idle";
    } catch {
      catalogError = "Catalog records could not be loaded. Try again.";
    } finally {
      catalogLoading = false;
    }
  }

  async function loadOlderRateRevisions() {
    if (!selectedPropertyId || ratesLoadingMore || revisions.length >= rateTotal) return;
    ratesLoadingMore = true;
    catalogError = "";
    const nextPage = ratePage + 1;
    try {
      const result = await request<{ items: Rate[]; page: number; total: number }>(
        `/api/admin/service-rates?propertyId=${encodeURIComponent(selectedPropertyId)}&limit=100&page=${nextPage}`,
      );
      if (result.page !== nextPage) throw new Error("catalog-rate-page-mismatch");
      revisions = [...revisions, ...result.items];
      ratePage = result.page;
      rateTotal = result.total;
    } catch {
      catalogError = "Older rate revisions could not be loaded. Try again.";
    } finally {
      ratesLoadingMore = false;
    }
  }

  async function changeProperty(event: Event) {
    selectedPropertyId = (event.currentTarget as HTMLSelectElement).value;
    publicServices = [];
    lookupState = "idle";
    roomLabelDrafts = {};
    roomAliasDrafts = {};
    serviceLabelDrafts = {};
    await loadPropertyCatalog();
  }

  async function changeLocale(event: Event) {
    locale = (event.currentTarget as HTMLSelectElement).value as Locale;
    await loadPropertyCatalog();
    if (lookupState === "loaded") await checkApprovedRates();
  }

  async function checkApprovedRates(event?: SubmitEvent) {
    event?.preventDefault();
    catalogError = "";
    lookupMessage = "";
    if (!selectedPropertyId) {
      lookupMessage = "Select a configured property before checking rates.";
      return;
    }
    if (queryMode === "date" && !rateDate) {
      lookupMessage = "Choose an explicit rate date before checking approved rates.";
      return;
    }
    if (queryMode === "stay" && (!stayFrom || !stayTo || stayTo <= stayFrom)) {
      lookupMessage = "Enter a complete stay window with checkout after arrival.";
      return;
    }
    lookupState = "loading";
    try {
      const query = propertyQuery();
      if (queryMode === "date") query.set("asOf", rateDate);
      else {
        query.set("stayFrom", stayFrom);
        query.set("stayTo", stayTo);
      }
      const result = await request<{ items: PublicService[] }>(`/api/catalog/services?${query}`);
      publicServices = result.items;
      lookupState = "loaded";
    } catch {
      lookupState = "error";
      lookupMessage = "Approved rates could not be checked. Try again.";
    }
  }

  async function mutate(success: string, action: string, operation: () => Promise<unknown>, after?: () => void) {
    busyAction = action;
    catalogError = "";
    catalogMessage = "";
    try {
      await operation();
      after?.();
      catalogMessage = success;
      await loadPropertyCatalog();
    } catch (error) {
      catalogError = mutationErrorMessage(error);
    } finally {
      busyAction = "";
    }
  }

  function post(url: string, body: unknown) {
    return request(url, { method: "POST", body: JSON.stringify(body) });
  }

  function patch(url: string, body: unknown) {
    return request(url, { method: "PATCH", body: JSON.stringify(body) });
  }

  async function createRoom(event: SubmitEvent) {
    event.preventDefault();
    if (!selectedPropertyId) return;
    await mutate("Room type added.", "room-create", () => post("/api/admin/rooms", {
      propertyId: selectedPropertyId,
      code: roomCode,
      displayNameVi: roomNameVi,
      displayNameEn: roomNameEn,
    }), () => { roomCode = ""; roomNameVi = ""; roomNameEn = ""; });
  }

  async function saveRoomLabel(room: Room) {
    const field = locale === "vi" ? "displayNameVi" : "displayNameEn";
    await mutate("Room label updated.", `room-label-${room.id}`, () => patch(`/api/admin/rooms/${room.id}`, { [field]: roomLabelDrafts[room.id] }));
  }

  async function saveRoomAliases(room: Room) {
    const aliases = (roomAliasDrafts[room.id] ?? "").split("\n").map((alias) => alias.trim()).filter(Boolean);
    await mutate("Room aliases updated.", `room-alias-${room.id}`, () => request(`/api/admin/rooms/${room.id}/aliases`, {
      method: "PUT",
      body: JSON.stringify({ locale, aliases }),
    }));
  }

  async function deactivateRoom(room: Room) {
    await mutate("Room type deactivated.", `room-deactivate-${room.id}`, () => request(`/api/admin/rooms/${room.id}`, { method: "DELETE" }));
  }

  async function createService(event: SubmitEvent) {
    event.preventDefault();
    if (!selectedPropertyId) return;
    await mutate("Service added.", "service-create", () => post("/api/admin/services", {
      propertyId: selectedPropertyId,
      code: serviceCode,
      labelVi: serviceLabelVi,
      labelEn: serviceLabelEn,
    }), () => { serviceCode = ""; serviceLabelVi = ""; serviceLabelEn = ""; });
  }

  async function saveServiceLabel(service: Service) {
    const field = locale === "vi" ? "labelVi" : "labelEn";
    await mutate("Service label updated.", `service-label-${service.id}`, () => patch(`/api/admin/services/${service.id}`, { [field]: serviceLabelDrafts[service.id] }));
  }

  async function deactivateService(service: Service) {
    await mutate("Service deactivated.", `service-deactivate-${service.id}`, () => request(`/api/admin/services/${service.id}`, { method: "DELETE" }));
  }

  function resetRateDraft() {
    editingRateId = "";
    rateAmount = "";
    rateUnit = "";
    includedText = "";
    policyReference = "";
    effectiveFrom = "";
    effectiveTo = "";
  }

  function editRateDraft(rate: Rate) {
    editingRateId = rate.id;
    selectedServiceId = adminServices.find((service) => service.code === rate.serviceCode)?.id ?? selectedServiceId;
    rateAmount = rate.amountVnd;
    rateUnit = rate.unit;
    includedText = rate.includedText ?? "";
    policyReference = rate.policyReference ?? "";
    effectiveFrom = rate.effectiveFrom;
    effectiveTo = rate.effectiveTo ?? "";
  }

  async function saveRateDraft(event: SubmitEvent) {
    event.preventDefault();
    if (!selectedServiceId || !rateUnit) return;
    const input = {
      ...(editingRateId ? {} : { serviceCodeId: selectedServiceId }),
      amountVnd: rateAmount,
      unit: rateUnit,
      includedText: includedText.trim() || null,
      policyReference: policyReference.trim() || null,
      effectiveFrom,
      effectiveTo: effectiveTo || null,
    };
    const action = editingRateId
      ? () => patch(`/api/admin/service-rates/${editingRateId}`, input)
      : () => post("/api/admin/service-rates", input);
    await mutate(editingRateId ? "Rate draft updated." : "Rate draft saved.", "rate-save", action, resetRateDraft);
  }

  async function approveRate(rate: Rate) {
    const reason = approvalReasons[rate.id] ?? "";
    await mutate("Rate approved.", `rate-approve-${rate.id}`, () => post(`/api/admin/service-rates/${rate.id}/approve`, { reason }));
  }

  async function retireRate(rate: Rate) {
    const reason = retirementReasons[rate.id] ?? "";
    await mutate("Rate retired.", `rate-retire-${rate.id}`, () => post(`/api/admin/service-rates/${rate.id}/retire`, { reason }));
  }

  function formatWindow(from: string, to: string | null) {
    return `${from}${to ? ` — ${to}` : " onward"}`;
  }
</script>

<main class="main-content catalog-content">
  <div class="page-heading">
    <div>
      <p class="eyebrow">Approved source data</p>
      <h1>Catalog</h1>
      <p class="page-description">Look up configured room types and approved service rates for a selected property and date.</p>
    </div>
  </div>

  {#if catalogError}<p class="form-error" role="alert" data-testid="catalog-error">{catalogError}</p>{/if}
  {#if catalogMessage}<p class="form-success" role="status" data-testid="catalog-feedback">{catalogMessage}</p>{/if}

  <section class="panel catalog-lookup-panel" aria-labelledby="catalog-lookup-title">
    <div class="panel-heading">
      <div class="panel-title-group">
        <span class="panel-icon" aria-hidden="true"><Tags size={17} /></span>
        <div><h2 id="catalog-lookup-title">Catalog lookup</h2><p>Property, locale and rate dates must be selected explicitly.</p></div>
      </div>
      {#if catalogLoading}<span class="catalog-loading" role="status"><span class="spinner" aria-hidden="true"></span>Loading catalog…</span>{/if}
    </div>
    <div class="catalog-lookup-controls">
      <div class="field-group">
        <label for="catalog-property">Property</label>
        <select id="catalog-property" value={selectedPropertyId} onchange={changeProperty} disabled={propertiesLoading || properties.length === 0}>
          <option value="">Select a property</option>
          {#each properties as property (property.id)}<option value={property.id}>{property.code}</option>{/each}
        </select>
      </div>
      <div class="field-group">
        <label for="catalog-locale">Locale</label>
        <select id="catalog-locale" bind:value={locale} onchange={changeLocale} disabled={!selectedPropertyId}>
          <option value="vi">Vietnamese</option><option value="en">English</option>
        </select>
      </div>
      <form class="catalog-rate-query" onsubmit={checkApprovedRates}>
        {#if queryMode === "date"}
          <div class="field-group"><label for="catalog-rate-date">Rate date</label><input id="catalog-rate-date" type="date" bind:value={rateDate} disabled={!selectedPropertyId} /></div>
        {:else}
          <div class="field-group"><label for="catalog-stay-from">Stay from</label><input id="catalog-stay-from" type="date" bind:value={stayFrom} disabled={!selectedPropertyId} /></div>
          <div class="field-group"><label for="catalog-stay-to">Stay to (exclusive)</label><input id="catalog-stay-to" type="date" bind:value={stayTo} disabled={!selectedPropertyId} /></div>
        {/if}
        <button class="button button-secondary catalog-mode-toggle" type="button" onclick={() => { queryMode = queryMode === "date" ? "stay" : "date"; lookupState = "idle"; publicServices = []; }} disabled={!selectedPropertyId}>
          {queryMode === "date" ? "Show stay window" : "Show rate date"}<ChevronDown size={14} aria-hidden="true" />
        </button>
        <button class="button button-primary catalog-check-button" type="submit" disabled={!selectedPropertyId || lookupState === "loading"}>
          {lookupState === "loading" ? "Checking…" : "Check approved rates"}
        </button>
      </form>
    </div>

    {#if propertiesLoading}
      <div class="catalog-empty-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading configured properties…</div>
    {:else if properties.length === 0}
      <div class="catalog-empty-state" role="status" data-testid="catalog-unconfigured"><CircleAlert size={18} aria-hidden="true" /><span>No properties have been configured.</span></div>
    {:else if !selectedPropertyId}
      <div class="catalog-empty-state" role="status">Select a configured property to view its catalog.</div>
    {:else}
      <div class="catalog-lookup-grid">
        <section class="catalog-lookup-section" aria-labelledby="catalog-rooms-title">
          <div class="catalog-section-heading"><div><h3 id="catalog-rooms-title">Room types</h3><p>Room prices are not stored or calculated here.</p></div></div>
          {#if catalogLoading}<div class="catalog-inline-state" role="status">Loading room types…</div>
          {:else if rooms.length === 0}<div class="catalog-inline-state" role="status" data-testid="catalog-room-empty">No room types have been configured.</div>
          {:else}<ul class="catalog-item-list">{#each rooms as room (room.id)}<li class="catalog-item" data-testid="catalog-public-room"><div><strong>{room.label}</strong><span>{room.code}</span></div>{#if room.aliases.length > 0}<small>{room.aliases.join(" · ")}</small>{/if}</li>{/each}</ul>{/if}
        </section>
        <section class="catalog-lookup-section" aria-labelledby="catalog-services-title">
          <div class="catalog-section-heading"><div><h3 id="catalog-services-title">Services and approved rates</h3><p>Only the approved unit rate is shown. No totals are calculated.</p></div></div>
          {#if lookupState === "idle"}<div class="catalog-inline-state" role="status">Choose an explicit rate date or stay window, then check approved rates.</div>
          {:else if lookupState === "loading"}<div class="catalog-inline-state" role="status">Checking approved service rates…</div>
          {:else if lookupState === "error"}<div class="catalog-inline-state catalog-inline-error" role="alert">{lookupMessage}</div>
          {:else if publicServices.length === 0}<div class="catalog-inline-state" role="status">No services have been configured for this property.</div>
          {:else}<ul class="catalog-item-list">{#each publicServices as service (service.id)}
            <li class="catalog-item catalog-public-service-row" data-testid="catalog-public-service">
              <div class="catalog-service-name"><strong>{service.label}</strong><span>{service.code}</span>{#if (service.aliases?.length ?? 0) > 0}<small>{service.aliases?.join(" · ")}</small>{/if}</div>
              {#if service.rateState === "effective" && service.rate}
                <div class="catalog-rate-result"><strong>{service.rate.amountVnd} VND</strong><span>{service.rate.unit}</span><small>Effective {formatWindow(service.rate.effectiveFrom, service.rate.effectiveTo)}</small>{#if service.rate.includedText}<small>{service.rate.includedText}</small>{/if}{#if service.rate.policyReference}<small>Policy reference: {service.rate.policyReference}</small>{/if}</div>
              {:else if service.rateState === "conflict"}
                <div class="catalog-rate-state is-conflict" role="status">Approved rate boundaries conflict with this stay window. Staff review is required.</div>
              {:else}
                <div class="catalog-rate-state" role="status">{queryMode === "date" ? "No approved rate is available for this date." : "No approved rate is available for this stay window."}</div>
              {/if}
            </li>
          {/each}</ul>{/if}
          {#if lookupMessage && lookupState === "idle"}<p class="catalog-query-message" role="alert">{lookupMessage}</p>{/if}
        </section>
      </div>
    {/if}
  </section>

  {#if isAdmin && selectedPropertyId}
    <section class="panel catalog-management-panel" aria-labelledby="catalog-room-management-title">
      <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><DoorOpen size={17} /></span><div><h2 id="catalog-room-management-title">Room type management</h2><p>Enter codes and bilingual labels from the approved Reservation catalog.</p></div></div></div>
      <form class="catalog-create-form" onsubmit={createRoom}>
        <div class="field-group"><label for="catalog-room-code">Room code</label><input id="catalog-room-code" bind:value={roomCode} maxlength="40" autocomplete="off" required /></div>
        <div class="field-group"><label for="catalog-room-name-vi">Vietnamese room label</label><input id="catalog-room-name-vi" bind:value={roomNameVi} maxlength="120" required /></div>
        <div class="field-group"><label for="catalog-room-name-en">English room label</label><input id="catalog-room-name-en" bind:value={roomNameEn} maxlength="120" required /></div>
        <button class="button button-primary" type="submit" disabled={busyAction === "room-create"}>{busyAction === "room-create" ? "Adding…" : "Add room type"}</button>
      </form>
      {#if adminRooms.length === 0}<div class="catalog-inline-state" role="status" data-testid="catalog-admin-room-empty">No room types have been configured.</div>
      {:else}<div class="catalog-admin-list">{#each adminRooms as room (room.id)}
        <article class="catalog-admin-row" data-testid="catalog-admin-room-row">
          <div class="catalog-admin-code"><strong>{room.code}</strong><span class="status-pill" class:is-disabled={!room.active}>{room.active ? "Active" : "Inactive"}</span></div>
          <div class="catalog-admin-edit-line"><div class="field-group"><label for={`catalog-room-label-${room.id}`}>Room label for {room.code} ({locale})</label><input id={`catalog-room-label-${room.id}`} value={roomLabelDrafts[room.id] ?? room.label} oninput={(event) => roomLabelDrafts[room.id] = (event.currentTarget as HTMLInputElement).value} disabled={!room.active} /></div><button class="button button-secondary" type="button" onclick={() => void saveRoomLabel(room)} disabled={!room.active || busyAction === `room-label-${room.id}`}>Save label</button></div>
          <div class="catalog-admin-edit-line"><div class="field-group"><label for={`catalog-room-aliases-${room.id}`}>Aliases ({locale}) for {room.code}</label><textarea id={`catalog-room-aliases-${room.id}`} rows="2" value={roomAliasDrafts[room.id] ?? room.aliases.join("\n")} oninput={(event) => roomAliasDrafts[room.id] = (event.currentTarget as HTMLTextAreaElement).value} disabled={!room.active}></textarea><span class="field-hint">Enter one approved alias per line.</span></div><button class="button button-secondary" type="button" onclick={() => void saveRoomAliases(room)} disabled={!room.active || busyAction === `room-alias-${room.id}`}>Save aliases</button></div>
          {#if room.active}<button class="button button-secondary catalog-deactivate-button" type="button" onclick={() => void deactivateRoom(room)} disabled={busyAction === `room-deactivate-${room.id}`}>Deactivate room</button>{/if}
        </article>
      {/each}</div>{/if}
    </section>
  {/if}

  {#if isAdmin && selectedPropertyId}
    <section class="panel catalog-management-panel" aria-labelledby="catalog-service-management-title">
      <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><Tags size={17} /></span><div><h2 id="catalog-service-management-title">Service management</h2><p>Enter only staff-approved service names and codes.</p></div></div></div>
      <form class="catalog-create-form" onsubmit={createService}>
        <div class="field-group"><label for="catalog-service-code">Service code</label><input id="catalog-service-code" bind:value={serviceCode} maxlength="40" autocomplete="off" required /></div>
        <div class="field-group"><label for="catalog-service-label-vi">Vietnamese service label</label><input id="catalog-service-label-vi" bind:value={serviceLabelVi} maxlength="120" required /></div>
        <div class="field-group"><label for="catalog-service-label-en">English service label</label><input id="catalog-service-label-en" bind:value={serviceLabelEn} maxlength="120" required /></div>
        <button class="button button-primary" type="submit" disabled={busyAction === "service-create"}>{busyAction === "service-create" ? "Adding…" : "Add service"}</button>
      </form>
      {#if adminServices.length === 0}<div class="catalog-inline-state" role="status" data-testid="catalog-admin-service-empty">No services have been configured.</div>
      {:else}<div class="catalog-admin-list">{#each adminServices as service (service.id)}
        <article class="catalog-admin-row" data-testid="catalog-service-row">
          <div class="catalog-admin-code"><strong>{service.code}</strong><span class="status-pill" class:is-disabled={!service.active}>{service.active ? "Active" : "Inactive"}</span></div>
          <div class="catalog-admin-edit-line"><div class="field-group"><label for={`catalog-service-label-${service.id}`}>Service label for {service.code} ({locale})</label><input id={`catalog-service-label-${service.id}`} value={serviceLabelDrafts[service.id] ?? service.label} oninput={(event) => serviceLabelDrafts[service.id] = (event.currentTarget as HTMLInputElement).value} disabled={!service.active} /></div><button class="button button-secondary" type="button" onclick={() => void saveServiceLabel(service)} disabled={!service.active || busyAction === `service-label-${service.id}`}>Save label</button></div>
          {#if service.active}<button class="button button-secondary catalog-deactivate-button" type="button" onclick={() => void deactivateService(service)} disabled={busyAction === `service-deactivate-${service.id}`}>Deactivate service</button>{/if}
        </article>
      {/each}</div>{/if}
    </section>
  {/if}

  {#if canEditRates && selectedPropertyId}
    <section class="panel catalog-management-panel" aria-labelledby="catalog-rate-management-title">
      <div class="panel-heading"><div class="panel-title-group"><span class="panel-icon" aria-hidden="true"><ShieldCheck size={17} /></span><div><h2 id="catalog-rate-management-title">Service-rate revisions</h2><p>Editors draft integer VND rates; an administrator approves them before lookup.</p></div></div><button class="button button-secondary" type="button" onclick={() => void loadPropertyCatalog()} disabled={catalogLoading}><RefreshCw size={14} aria-hidden="true" />Refresh</button></div>
      <form class="catalog-rate-form" onsubmit={saveRateDraft}>
        <div class="field-group"><label for="catalog-rate-service">Service for rate</label><select id="catalog-rate-service" bind:value={selectedServiceId} required disabled={services.length === 0}><option value="">Select an active service</option>{#each services as service (service.id)}<option value={service.id}>{service.code} — {service.label}</option>{/each}</select></div>
        <div class="field-group"><label for="catalog-rate-amount">Rate amount in VND</label><input id="catalog-rate-amount" type="text" inputmode="numeric" pattern={"0|[1-9][0-9]{0,12}"} bind:value={rateAmount} required /></div>
        <div class="field-group"><label for="catalog-rate-unit">Rate unit</label><select id="catalog-rate-unit" bind:value={rateUnit} required><option value="">Select a unit</option><option value="PER_NIGHT">Per night</option><option value="PER_PERSON">Per person</option><option value="PER_STAY">Per stay</option></select></div>
        <div class="field-group"><label for="catalog-rate-from">Rate effective from</label><input id="catalog-rate-from" type="date" bind:value={effectiveFrom} required /></div>
        <div class="field-group"><label for="catalog-rate-to">Rate effective to (exclusive)</label><input id="catalog-rate-to" type="date" bind:value={effectiveTo} /></div>
        <div class="field-group"><label for="catalog-rate-included">Approved inclusions</label><input id="catalog-rate-included" bind:value={includedText} maxlength="500" /></div>
        <div class="field-group"><label for="catalog-rate-policy">Policy reference</label><input id="catalog-rate-policy" bind:value={policyReference} maxlength="160" /></div>
        <div class="catalog-form-actions">
          <button class="button button-primary" type="submit" disabled={busyAction === "rate-save" || services.length === 0}>{editingRateId ? "Update rate draft" : "Save rate draft"}</button>
          {#if editingRateId}<button class="button button-secondary" type="button" onclick={resetRateDraft}>Cancel edit</button>{/if}
        </div>
      </form>
      {#if revisions.length === 0}<div class="catalog-inline-state" role="status" data-testid="catalog-rate-empty">No rate revisions have been entered for this property.</div>
      {:else}<div class="catalog-rate-list">{#each revisions as rate (rate.id)}
        <article class="catalog-rate-row" data-testid="catalog-rate-row">
          <div class="catalog-rate-heading"><div><strong>{rate.serviceCode} · {rate.serviceLabel}</strong><span>Revision {rate.revision} · {rate.amountVnd} VND · {rate.unit}</span><small>Effective {formatWindow(rate.effectiveFrom, rate.effectiveTo)}</small>{#if rate.includedText}<small>{rate.includedText}</small>{/if}{#if rate.policyReference}<small>Policy reference: {rate.policyReference}</small>{/if}</div><span class="status-pill" class:is-disabled={rate.status === "RETIRED"}>{rate.status}</span></div>
          {#if rate.status === "DRAFT"}
            <div class="catalog-rate-actions">
              <button class="button button-secondary" type="button" onclick={() => editRateDraft(rate)}>Edit draft</button>
              {#if isAdmin}<form class="catalog-reason-form" onsubmit={(event) => { event.preventDefault(); void approveRate(rate); }}><label for={`catalog-approve-${rate.id}`}>Reason for rate approval</label><input id={`catalog-approve-${rate.id}`} value={approvalReasons[rate.id] ?? ""} oninput={(event) => approvalReasons[rate.id] = (event.currentTarget as HTMLInputElement).value} minlength="3" maxlength="500" required /><button class="button button-primary" type="submit" disabled={busyAction === `rate-approve-${rate.id}`}>Approve rate</button></form>{/if}
              {#if !isAdmin}<p class="catalog-footer-note">Awaiting administrator approval.</p>{/if}
            </div>
          {:else if rate.status === "APPROVED" && isAdmin}
            <form class="catalog-reason-form" onsubmit={(event) => { event.preventDefault(); void retireRate(rate); }}><label for={`catalog-retire-${rate.id}`}>Reason for rate retirement</label><input id={`catalog-retire-${rate.id}`} value={retirementReasons[rate.id] ?? ""} oninput={(event) => retirementReasons[rate.id] = (event.currentTarget as HTMLInputElement).value} minlength="3" maxlength="500" required /><button class="button button-secondary" type="submit" disabled={busyAction === `rate-retire-${rate.id}`}>Retire rate</button></form>
          {:else if rate.approval}<p class="catalog-audit-note">Approved by {rate.approval.actorName ?? "administrator"}{rate.approval.reason ? ` · ${rate.approval.reason}` : ""}</p>{/if}
          {#if rate.retirement}<p class="catalog-audit-note">Retired by {rate.retirement.actorName ?? "administrator"}{rate.retirement.reason ? ` · ${rate.retirement.reason}` : ""}</p>{/if}
        </article>
      {/each}</div>
        {#if revisions.length < rateTotal}<div class="catalog-load-more"><p class="catalog-footer-note">Showing {revisions.length} of {rateTotal} rate revisions.</p><button class="button button-secondary" type="button" onclick={() => void loadOlderRateRevisions()} disabled={ratesLoadingMore || catalogLoading}>{ratesLoadingMore ? "Loading…" : "Load older revisions"}</button></div>{/if}
      {/if}
    </section>
  {/if}

  {#if !selectedPropertyId && !propertiesLoading && properties.length > 0 && canEditRates}
    <div class="catalog-empty-state" role="status"><Check size={17} aria-hidden="true" />Choose a property to manage its service rates.</div>
  {/if}
</main>
