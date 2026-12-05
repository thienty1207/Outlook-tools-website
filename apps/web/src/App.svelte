<script lang="ts">
  import {
    ArrowRight,
    BookOpen,
    ChevronDown,
    FileText,
    KeyRound,
    LogOut,
    Mail,
    Moon,
    Shield,
    Sun,
    Tags,
    Settings as SettingsIcon,
    UserPlus,
    Users,
  } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { nextTheme, resolveTheme, type Theme } from "./lib/theme";
  import Catalog from "./lib/Catalog.svelte";
  import EmailComposer from "./lib/EmailComposer.svelte";
  import KnowledgeBase from "./lib/KnowledgeBase.svelte";
  import Templates from "./lib/Templates.svelte";
  import QuickCfm from "./lib/QuickCfm.svelte";
  import Settings from "./lib/Settings.svelte";

  type Role = "user" | "editor" | "admin";
  type CurrentUser = { id: string; displayName: string; role: Role };
  type Account = { id: string; name: string; email: string; role: Role; disabled: boolean; createdAt: string };
  type SessionState = "loading" | "authenticated" | "anonymous" | "error";

  const themeStorageKey = "brt.theme";
  const initialPath = window.location.pathname;
  const isLoginPage = initialPath === "/login";
  const isAdminPage = initialPath === "/admin/users";
  const isKnowledgeBasePage = initialPath === "/knowledge-base";
  const isCatalogPage = initialPath === "/catalog";
  const isTemplatesPage = initialPath === "/templates";
  const isEmailPage = initialPath === "/email";
  const isCfmPage = initialPath === "/cfm";
  const isSettingsPage = initialPath === "/settings";
  const isManagementPage = isKnowledgeBasePage || isCatalogPage || isTemplatesPage || isAdminPage;
  let theme = $state<Theme>("light");
  let sessionState = $state<SessionState>("loading");
  let currentUser = $state<CurrentUser | null>(null);
  let sessionError = $state("");
  let loginEmail = $state("");
  let loginPassword = $state("");
  let loginBusy = $state(false);
  let loginError = $state("");
  let logoutBusy = $state(false);
  let logoutError = $state("");
  let adminLoading = $state(false);
  let adminError = $state("");
  let adminMessage = $state("");
  let accounts = $state<Account[]>([]);
  let createName = $state("");
  let createEmail = $state("");
  let createPassword = $state("");
  let createRole = $state<Role>("user");
  let createBusy = $state(false);
  let roleDrafts = $state<Record<string, Role>>({});
  let resetPasswordDrafts = $state<Record<string, string>>({});
  let accountBusyId = $state("");

  onMount(() => {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    theme = resolveTheme(localStorage.getItem(themeStorageKey), systemTheme.matches ? "dark" : "light");

    const updateSystemTheme = (event: MediaQueryListEvent) => {
      const savedPreference = localStorage.getItem(themeStorageKey);
      if (savedPreference !== "light" && savedPreference !== "dark") {
        theme = event.matches ? "dark" : "light";
      }
    };
    systemTheme.addEventListener("change", updateSystemTheme);
    void loadSession();
    return () => systemTheme.removeEventListener("change", updateSystemTheme);
  });

  function toggleTheme() {
    theme = nextTheme(theme);
    localStorage.setItem(themeStorageKey, theme);
  }

  function safeNextPath(): string {
    const requested = new URLSearchParams(window.location.search).get("next");
    if (!requested || !requested.startsWith("/")) return "/";
    try {
      const destination = new URL(requested, window.location.origin);
      if (destination.origin !== window.location.origin) return "/";
      return `${destination.pathname}${destination.search}${destination.hash}`;
    } catch {
      return "/";
    }
  }

  function loginPathFor(path: string) {
    return `/login?next=${encodeURIComponent(path)}`;
  }

  async function loadSession() {
    sessionState = "loading";
    sessionError = "";
    try {
      const response = await fetch("/api/me", { credentials: "same-origin", headers: { accept: "application/json" } });
      if (response.status === 401) {
        currentUser = null;
        sessionState = "anonymous";
        if (!isLoginPage) window.location.replace(loginPathFor(`${window.location.pathname}${window.location.search}`));
        return;
      }
      if (!response.ok) throw new Error("session-unavailable");
      currentUser = await response.json() as CurrentUser;
      sessionState = "authenticated";
      if (isLoginPage) {
        window.location.replace(safeNextPath());
        return;
      }
      if (isAdminPage && currentUser.role !== "admin") {
        window.location.replace("/");
        return;
      }
      if (isAdminPage) await loadAccounts();
    } catch {
      currentUser = null;
      sessionState = "error";
      sessionError = "BRT could not check your sign-in. Try again.";
    }
  }

  async function signIn(event: SubmitEvent) {
    event.preventDefault();
    loginBusy = true;
    loginError = "";
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      loginPassword = "";
      if (!response.ok) {
        loginError = response.status === 429
          ? "Sign-in is temporarily unavailable. Wait a little and try again."
          : "Email or password is incorrect. Try again.";
        return;
      }
      window.location.replace(safeNextPath());
    } catch {
      loginPassword = "";
      loginError = "BRT could not sign you in. Check your connection and try again.";
    } finally {
      loginBusy = false;
    }
  }

  async function signOut() {
    logoutBusy = true;
    logoutError = "";
    try {
      const response = await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "{}",
      });
      if (!response.ok) throw new Error("sign-out-failed");
      window.location.replace("/login");
    } catch {
      logoutError = "BRT could not end this session. Try again.";
    } finally {
      logoutBusy = false;
    }
  }

  async function loadAccounts() {
    adminLoading = true;
    adminError = "";
    try {
      const response = await fetch("/api/admin/users", { credentials: "same-origin", headers: { accept: "application/json" } });
      if (response.status === 401) {
        window.location.replace(loginPathFor("/admin/users"));
        return;
      }
      if (response.status === 403) {
        window.location.replace("/");
        return;
      }
      if (!response.ok) throw new Error("account-list-failed");
      const result = await response.json() as { users: Account[] };
      accounts = result.users;
    } catch {
      adminError = "User accounts could not be loaded. Try again.";
    } finally {
      adminLoading = false;
    }
  }

  async function createAccount(event: SubmitEvent) {
    event.preventDefault();
    createBusy = true;
    adminError = "";
    adminMessage = "";
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ name: createName, email: createEmail, password: createPassword, role: createRole }),
      });
      createPassword = "";
      if (!response.ok) throw new Error("account-create-failed");
      createName = "";
      createEmail = "";
      createRole = "user";
      adminMessage = "Account created.";
      await loadAccounts();
    } catch {
      adminError = "Account could not be created. Check the details and try again.";
    } finally {
      createBusy = false;
    }
  }

  async function updateRole(account: Account) {
    const role = roleDrafts[account.id] ?? account.role;
    accountBusyId = account.id;
    adminError = "";
    adminMessage = "";
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/role`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ role }),
      });
      if (!response.ok) throw new Error("role-update-failed");
      adminMessage = "Role updated. The user will need to sign in again.";
      await loadAccounts();
    } catch {
      adminError = "Role could not be changed. Try again.";
    } finally {
      accountBusyId = "";
    }
  }

  async function toggleDisabled(account: Account) {
    accountBusyId = account.id;
    adminError = "";
    adminMessage = "";
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/disabled`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ disabled: !account.disabled }),
      });
      if (!response.ok) throw new Error("account-status-failed");
      adminMessage = account.disabled ? "Account enabled." : "Account disabled and signed-out.";
      await loadAccounts();
    } catch {
      adminError = "Account status could not be changed. Try again.";
    } finally {
      accountBusyId = "";
    }
  }

  async function resetPassword(account: Account) {
    const password = resetPasswordDrafts[account.id] ?? "";
    accountBusyId = account.id;
    adminError = "";
    adminMessage = "";
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(account.id)}/password-reset`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ password }),
      });
      resetPasswordDrafts[account.id] = "";
      if (!response.ok) throw new Error("password-reset-failed");
      adminMessage = "Password reset. The user will need to sign in again.";
      await loadAccounts();
    } catch {
      resetPasswordDrafts[account.id] = "";
      adminError = "Password could not be reset. Use at least 12 characters and try again.";
    } finally {
      accountBusyId = "";
    }
  }
</script>

<svelte:head>
  <title>{isLoginPage ? "Sign in · BRT" : isAdminPage ? "User management · BRT" : isKnowledgeBasePage ? "Knowledge Base · BRT" : isCatalogPage ? "Catalog · BRT" : isTemplatesPage ? "Templates · BRT" : isEmailPage ? "Email composer · BRT" : isCfmPage ? "Quick CFM · BRT" : isSettingsPage ? "Settings · BRT" : "BRT · Workspace"}</title>
  <meta name="description" content="Secure internal workspace for approved reservation correspondence." />
</svelte:head>

<div class="app-shell" data-theme={theme}>
  {#if isLoginPage}
    <main class="login-layout">
      <section class="login-card" aria-labelledby="login-title">
        <a class="brand login-brand" href="/" aria-label="BRT home">
          <span class="brand-mark" aria-hidden="true"><Mail size={17} strokeWidth={2.2} /></span>
          <span class="brand-name">BRT</span>
        </a>
        {#if sessionState === "loading"}
          <div class="state-message" role="status">Checking your sign-in…</div>
        {:else if sessionState === "error"}
          <div class="state-message error-message" role="alert">
            <p>{sessionError}</p>
            <button class="button button-secondary" type="button" onclick={() => void loadSession()}>Try again</button>
          </div>
        {:else}
          <div class="login-heading">
            <div class="login-icon" aria-hidden="true"><Shield size={19} strokeWidth={1.9} /></div>
            <p class="eyebrow">Internal workspace</p>
            <h1 id="login-title">Sign in to BRT</h1>
            <p class="page-description">Use the account provided by your BRT administrator.</p>
          </div>
          <form class="login-form" onsubmit={signIn}>
            <label for="login-email">Email address</label>
            <input id="login-email" type="email" autocomplete="username" bind:value={loginEmail} required disabled={loginBusy} />
            <label for="login-password">Password</label>
            <input id="login-password" type="password" autocomplete="current-password" bind:value={loginPassword} required disabled={loginBusy} />
            {#if loginError}<p class="form-error" role="alert">{loginError}</p>{/if}
            <button class="button button-primary login-submit" type="submit" disabled={loginBusy}>
              {#if loginBusy}<span class="spinner" aria-hidden="true"></span>Signing in…{:else}Sign in<ArrowRight size={16} aria-hidden="true" />{/if}
            </button>
          </form>
          <p class="login-help">If you do not have an account, contact your BRT administrator.</p>
        {/if}
      </section>
      <button
        class="theme-toggle login-theme-toggle"
        type="button"
        onclick={toggleTheme}
        aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
        title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
      >
        {#if theme === "light"}<Moon size={17} aria-hidden="true" />{:else}<Sun size={17} aria-hidden="true" />{/if}
      </button>
    </main>
  {:else if sessionState === "loading"}
    <main class="protected-state" role="status" aria-label="Checking your account">
      <span class="spinner spinner-large" aria-hidden="true"></span>
      <p>Checking your account…</p>
    </main>
  {:else if sessionState === "error"}
    <main class="protected-state">
      <div class="state-panel" role="alert">
        <h1>Workspace unavailable</h1>
        <p>{sessionError}</p>
        <button class="button button-primary" type="button" onclick={() => void loadSession()}>Try again</button>
      </div>
    </main>
  {:else if currentUser}
    <header class="topbar">
      <a class="brand" href="/" aria-label="BRT workspace home">
        <span class="brand-mark" aria-hidden="true"><Mail size={17} strokeWidth={2.2} /></span>
        <span class="brand-name">BRT</span>
      </a>
      <nav class="primary-nav" aria-label="Primary navigation">
        <a class="nav-link" class:is-current={!isAdminPage && !isKnowledgeBasePage && !isCatalogPage && !isTemplatesPage && !isEmailPage && !isCfmPage && !isSettingsPage} href="/" aria-current={!isAdminPage && !isKnowledgeBasePage && !isCatalogPage && !isTemplatesPage && !isEmailPage && !isCfmPage && !isSettingsPage ? "page" : undefined}>
          <Mail size={16} aria-hidden="true" /><span>Workspace</span>
        </a>
        <a class="nav-link" class:is-current={isEmailPage} href="/email" aria-current={isEmailPage ? "page" : undefined}>
          <Mail size={16} aria-hidden="true" /><span>Email composer</span>
        </a>
        <a class="nav-link" class:is-current={isCfmPage} href="/cfm" aria-current={isCfmPage ? "page" : undefined}>
          <FileText size={16} aria-hidden="true" /><span>Quick CFM</span>
        </a>
        {#if currentUser.role === "editor" || currentUser.role === "admin"}
          <details class="manage-nav" open={isManagementPage}>
            <summary class="nav-link" class:is-current={isManagementPage} aria-label="Manage approved content, property setup and access">
              <BookOpen size={16} aria-hidden="true" /><span>Manage</span><ChevronDown class="manage-nav-chevron" size={14} aria-hidden="true" />
            </summary>
            <div class="manage-menu" aria-label="Management and approved setup">
              <p class="manage-menu-heading">Property & approved content</p>
              <a class="manage-menu-link" href="/knowledge-base" aria-current={isKnowledgeBasePage ? "page" : undefined}>
                <BookOpen size={16} aria-hidden="true" />
                <span><strong>Knowledge Base</strong><small>Guest policies and approved content</small></span>
              </a>
              <a class="manage-menu-link" href="/catalog" aria-current={isCatalogPage ? "page" : undefined}>
                <Tags size={16} aria-hidden="true" />
                <span><strong>Catalog</strong><small>Properties, rooms, services and rates</small></span>
              </a>
              <a class="manage-menu-link" href="/templates" aria-current={isTemplatesPage ? "page" : undefined}>
                <FileText size={16} aria-hidden="true" />
                <span><strong>Templates</strong><small>Approved email and CFM forms</small></span>
              </a>
              {#if currentUser.role === "admin"}
                <p class="manage-menu-heading manage-menu-heading-separated">User access</p>
                <a class="manage-menu-link" href="/admin/users" aria-current={isAdminPage ? "page" : undefined}>
                  <Users size={16} aria-hidden="true" />
                  <span><strong>User management</strong><small>Accounts, roles and sign-in access</small></span>
                </a>
              {/if}
            </div>
          </details>
        {/if}
      </nav>
      <div class="topbar-actions">
        <span class="workspace-label">{currentUser.displayName}</span>
        <span class="topbar-divider" aria-hidden="true"></span>
        <a class="settings-shortcut" class:is-current={isSettingsPage} href="/settings" aria-label="Settings" title="Settings" aria-current={isSettingsPage ? "page" : undefined}>
          <SettingsIcon size={16} aria-hidden="true" /><span>Settings</span>
        </a>
        <button
          class="theme-toggle"
          type="button"
          onclick={toggleTheme}
          aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
          title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
        >
          {#if theme === "light"}<Moon size={17} aria-hidden="true" />{:else}<Sun size={17} aria-hidden="true" />{/if}
        </button>
        <button class="logout-button" type="button" onclick={() => void signOut()} disabled={logoutBusy}>
          <LogOut size={15} aria-hidden="true" />{logoutBusy ? "Signing out…" : "Log out"}
        </button>
      </div>
    </header>

    {#if isAdminPage && currentUser.role === "admin"}
      <main class="main-content admin-content">
        <div class="page-heading">
          <div>
            <p class="eyebrow">Access control</p>
            <h1>User management</h1>
            <p class="page-description">Create accounts, assign access and revoke sessions for this workspace.</p>
          </div>
        </div>
        {#if logoutError}<p class="form-error" role="alert">{logoutError}</p>{/if}
        {#if adminError}<p class="form-error" role="alert">{adminError}</p>{/if}
        {#if adminMessage}<p class="form-success" role="status" data-testid="admin-feedback">{adminMessage}</p>{/if}

        <section class="panel account-create-panel" aria-labelledby="create-account-title">
          <div class="panel-heading">
            <div class="panel-title-group">
              <span class="panel-icon" aria-hidden="true"><UserPlus size={17} /></span>
              <div><h2 id="create-account-title">Create account</h2><p>Only approved staff should receive access.</p></div>
            </div>
          </div>
          <form class="create-account-form" onsubmit={createAccount}>
            <div class="field-group"><label for="new-user-name">Display name</label><input id="new-user-name" bind:value={createName} maxlength="100" autocomplete="off" required disabled={createBusy} /></div>
            <div class="field-group"><label for="new-user-email">New user email</label><input id="new-user-email" type="email" bind:value={createEmail} maxlength="254" autocomplete="off" required disabled={createBusy} /></div>
            <div class="field-group"><label for="new-user-password">Temporary password</label><input id="new-user-password" type="password" bind:value={createPassword} minlength="12" maxlength="128" autocomplete="new-password" required disabled={createBusy} /><span class="field-hint">At least 12 characters. Share it through your approved channel.</span></div>
            <div class="field-group"><label for="new-user-role">Role</label><select id="new-user-role" bind:value={createRole} disabled={createBusy}><option value="user">User</option><option value="editor">Editor</option><option value="admin">Admin</option></select></div>
            <button class="button button-primary create-account-button" type="submit" disabled={createBusy}><UserPlus size={16} aria-hidden="true" />{createBusy ? "Creating…" : "Create account"}</button>
          </form>
        </section>

        <section class="panel accounts-panel" aria-labelledby="accounts-heading">
          <div class="panel-heading">
            <div class="panel-title-group">
              <span class="panel-icon" aria-hidden="true"><Users size={17} /></span>
              <div><h2 id="accounts-heading">Workspace accounts</h2><p>Role, access status and password recovery.</p></div>
            </div>
            <button class="button button-secondary refresh-button" type="button" onclick={() => void loadAccounts()} disabled={adminLoading}>Refresh</button>
          </div>
          {#if adminLoading}
            <div class="table-state" role="status"><span class="spinner" aria-hidden="true"></span>Loading accounts…</div>
          {:else if accounts.length === 0}
            <div class="table-state empty-accounts" role="status"><Users size={20} aria-hidden="true" /><p>No accounts are configured.</p></div>
          {:else}
            <div class="account-list" aria-label="User accounts">
              {#each accounts as account (account.id)}
                <article class="account-row">
                  <div class="account-person">
                    <div class="account-avatar" aria-hidden="true">{account.name.slice(0, 1).toUpperCase()}</div>
                    <div class="account-person-details"><h3>{account.name}</h3><p>{account.email}</p></div>
                    <span class="status-pill" class:is-disabled={account.disabled}>{account.disabled ? "Disabled" : "Active"}</span>
                  </div>
                  <div class="account-controls">
                    <div class="field-group compact-field"><label for={`role-${account.id}`}>Role</label><select id={`role-${account.id}`} value={roleDrafts[account.id] ?? account.role} onchange={(event) => roleDrafts[account.id] = (event.currentTarget as HTMLSelectElement).value as Role} disabled={accountBusyId === account.id || account.id === currentUser.id}><option value="user">User</option><option value="editor">Editor</option><option value="admin">Admin</option></select></div>
                    <button class="button button-secondary" type="button" onclick={() => void updateRole(account)} disabled={accountBusyId === account.id || account.id === currentUser.id || (roleDrafts[account.id] ?? account.role) === account.role}>Save role</button>
                    <button class="button button-secondary" type="button" onclick={() => void toggleDisabled(account)} disabled={accountBusyId === account.id || account.id === currentUser.id}>{account.disabled ? "Enable" : "Disable"}</button>
                  </div>
                  <form class="password-reset-form" onsubmit={(event) => { event.preventDefault(); void resetPassword(account); }}>
                    <KeyRound size={15} aria-hidden="true" />
                    <label class="visually-hidden" for={`reset-${account.id}`}>New password for {account.name}</label>
                    <input id={`reset-${account.id}`} type="password" minlength="12" maxlength="128" autocomplete="new-password" placeholder="New password (12+ characters)" value={resetPasswordDrafts[account.id] ?? ""} oninput={(event) => resetPasswordDrafts[account.id] = (event.currentTarget as HTMLInputElement).value} disabled={accountBusyId === account.id} required />
                    <button class="button button-secondary" type="submit" disabled={accountBusyId === account.id}>Reset password</button>
                  </form>
                </article>
              {/each}
            </div>
          {/if}
        </section>
      </main>
    {:else if isKnowledgeBasePage}
      <KnowledgeBase role={currentUser.role} userId={currentUser.id} />
    {:else if isCatalogPage}
      <Catalog role={currentUser.role} userId={currentUser.id} />
    {:else if isTemplatesPage}
      <Templates role={currentUser.role} userId={currentUser.id} />
    {:else if isEmailPage}
      <EmailComposer userId={currentUser.id} />
    {:else if isCfmPage}
      <QuickCfm userId={currentUser.id} />
    {:else if isSettingsPage}
      <Settings role={currentUser.role} userId={currentUser.id} />
    {:else}
      <main id="workspace" class="main-content client-home">
        <div class="page-heading">
          <div>
            <p class="eyebrow">Staff reservation workspace</p>
            <h1>Prepare a guest response</h1>
            <p class="page-description">Choose the correspondence you need. Review the booking and approved property details before copying it to Outlook.</p>
          </div>
        </div>
        {#if logoutError}<p class="form-error" role="alert">{logoutError}</p>{/if}
        <section class="client-home-intro" aria-label="How to use the workspace">
          <span class="client-home-intro-icon" aria-hidden="true"><Mail size={18} /></span>
          <div><h2>Work on one booking at a time</h2><p>BRT prepares correspondence for staff. It does not create reservations or keep guest booking history.</p></div>
        </section>
        <section class="client-workflow-grid" aria-label="Start a correspondence workflow">
          <a class="client-workflow-card" href="/email">
            <span class="client-workflow-icon" aria-hidden="true"><Mail size={20} /></span>
            <span class="client-workflow-copy"><span class="eyebrow">EMAIL</span><strong>Compose an email</strong><span>Prepare a guest reply using approved content and the booking details you provide.</span></span>
            <span class="client-workflow-action">Start email <ArrowRight size={16} aria-hidden="true" /></span>
          </a>
          <a class="client-workflow-card" href="/cfm">
            <span class="client-workflow-icon" aria-hidden="true"><FileText size={20} /></span>
            <span class="client-workflow-copy"><span class="eyebrow">CONFIRMATION</span><strong>Prepare a Quick CFM</strong><span>Review parsed booking details and create an approved confirmation letter.</span></span>
            <span class="client-workflow-action">Start CFM <ArrowRight size={16} aria-hidden="true" /></span>
          </a>
        </section>
        <p class="client-home-note">Only configured and approved property information is available. Missing setup is shown before a draft can be prepared.</p>
      </main>
    {/if}
    <footer class="app-footer"><span>BRT</span><span>Internal correspondence workspace</span></footer>
  {/if}
</div>
