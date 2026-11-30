<script lang="ts">
  import { FileText, Mail, Moon, Sun } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { nextTheme, resolveTheme, type Theme } from "./lib/theme";

  const themeStorageKey = "brt.theme";
  let theme = $state<Theme>("light");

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
    return () => systemTheme.removeEventListener("change", updateSystemTheme);
  });

  function toggleTheme() {
    theme = nextTheme(theme);
    localStorage.setItem(themeStorageKey, theme);
  }
</script>

<svelte:head>
  <title>BRT · Workspace</title>
  <meta
    name="description"
    content="Internal workspace for drafting reservation email and CFM correspondence."
  />
</svelte:head>

<div class="app-shell" data-theme={theme}>
  <header class="topbar">
    <a class="brand" href="/" aria-label="BRT workspace home">
      <span class="brand-mark" aria-hidden="true"><Mail size={17} strokeWidth={2.2} /></span>
      <span class="brand-name">BRT</span>
    </a>

    <nav class="primary-nav" aria-label="Primary navigation">
      <a class="nav-link is-current" href="#workspace" aria-current="page">
        <Mail size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>Workspace</span>
      </a>
    </nav>

    <div class="topbar-actions">
      <span class="workspace-label">Reservation workspace</span>
      <span class="topbar-divider" aria-hidden="true"></span>
      <button
        class="theme-toggle"
        type="button"
        onclick={toggleTheme}
        aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
        title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
      >
        {#if theme === "light"}
          <Moon size={17} strokeWidth={1.9} aria-hidden="true" />
        {:else}
          <Sun size={17} strokeWidth={1.9} aria-hidden="true" />
        {/if}
      </button>
    </div>
  </header>

  <main id="workspace" class="main-content">
    <div class="page-heading">
      <div>
        <p class="eyebrow">Reservation tools</p>
        <h1>Email and CFM workspace</h1>
        <p class="page-description">
          Prepare correspondence with approved details, then review it before sending from Outlook.
        </p>
      </div>
    </div>

    <div class="workbench" role="group" aria-label="Draft and preview workspace">
      <section class="panel draft-panel" aria-labelledby="draft-heading">
        <div class="panel-heading">
          <div class="panel-title-group">
            <span class="panel-icon" aria-hidden="true"><FileText size={17} strokeWidth={1.8} /></span>
            <div>
              <h2 id="draft-heading">Draft details</h2>
              <p>Choose a correspondence workflow to begin.</p>
            </div>
          </div>
        </div>
        <div class="panel-empty-state" role="status">
          <span class="empty-state-icon" aria-hidden="true"><Mail size={20} strokeWidth={1.7} /></span>
          <h3>Drafting tools are not available yet</h3>
          <p>Email and CFM forms will be added in their approved implementation phases.</p>
        </div>
      </section>

      <section class="panel preview-panel" aria-labelledby="preview-heading">
        <div class="panel-heading">
          <div class="panel-title-group">
            <span class="panel-icon" aria-hidden="true"><Mail size={17} strokeWidth={1.8} /></span>
            <div>
              <h2 id="preview-heading">Email preview</h2>
              <p>Review the draft before copying it to Outlook.</p>
            </div>
          </div>
        </div>
        <div class="preview-canvas" role="status" aria-live="polite">
          <div class="preview-empty-state">
            <span class="empty-state-icon" aria-hidden="true"><FileText size={20} strokeWidth={1.7} /></span>
            <h3>No draft to preview</h3>
            <p>A correspondence preview will appear here when that workflow is available.</p>
          </div>
        </div>
      </section>
    </div>
  </main>

  <footer class="app-footer">
    <span>BRT</span>
    <span>Internal correspondence workspace</span>
  </footer>
</div>
