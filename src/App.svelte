<script lang="ts">
  import './app/app.css';
  import { onMount } from 'svelte';
  import { atelier as a } from './app/state.svelte';
  import { download } from './app/storage';
  import LeftPanel from './app/components/LeftPanel.svelte';
  import TextView from './app/components/TextView.svelte';
  import RightPanel from './app/components/RightPanel.svelte';
  import Projects from './app/components/Projects.svelte';
  import Icon from './app/components/Icon.svelte';
  import AnalyseDialog from './app/components/AnalyseDialog.svelte';
  import FormsDialog from './app/components/FormsDialog.svelte';

  let ready = $state(false);
  const atHome = $derived(a.home || !a.engine);

  onMount(async () => {
    await a.restore();
    // écran étroit : les volets passent au-dessus et au-dessous du texte, celui des règles commence replié
    if (window.innerWidth < 900) a.leftOpen = false;
    ready = true;
  });

  function saveFile() {
    const data = a.projectData();
    if (!data) return;
    download(a.meta.file + '.moderniser.json', JSON.stringify(data), 'application/json');
    void a.downloaded();
  }

  function onKey(e: KeyboardEvent) {
    if (atHome) {
      if (e.key === 'Escape') a.side = null;
      return;
    }
    if (!a.engine || a.analyseOpen || a.formsOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement;
    const k = e.key;
    // Entrée dans l'aperçu (case à cocher comprise) : appliquer les changements retenus
    const inPreview = !!t?.closest?.('[data-preview]');
    if (k === 'Enter' && a.preview && !a.edit && (t === document.body || (inPreview && (t as HTMLInputElement).type === 'checkbox'))) {
      e.preventDefault();
      a.applyFromKey(e.repeat);
      return;
    }
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
      if (k === 'Escape') t.blur();
      return;
    }
    if (k === 'j' || k === 'J') a.jump('prop', 1);
    else if (k === 'k' || k === 'K') a.jump('prop', -1);
    else if (k === 'r' || k === 'R') a.toggleReviewed(a.cur);
    else if ((k === 'n' || k === 'N') && !a.edit) a.openEdit(null);
    else if (k === '/') {
      document.getElementById('atelier-q')?.focus();
    } else if (k === 'Escape') {
      if (a.side) a.side = null;
      else if (a.hov) a.hov = null;
      else if (a.sel !== null) a.closeSel();
    } else if ((k === 'a' || k === 'A') && a.sel !== null) {
      const p = a.engine.propositions(a.sel)[0];
      if (p && !p.each) a.applyHere(a.sel, p.ruleId, 0);
    } else if (/^[1-9]$/.test(k) && a.sel !== null) {
      const p = a.engine.propositions(a.sel)[0];
      const vi = +k - 1;
      if (p && vi < p.forms.length) a.applyHere(a.sel, p.ruleId, vi);
    } else return;
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={onKey} />
<svelte:head>
  <title>{!ready ? '' : atHome ? 'Mes projets · ' : a.textTitle + ' · '}Atelier de modernisation</title>
</svelte:head>

<div class="app">
  <header class="top">
    <div class="brand">
      <span class="logo" aria-hidden="true"><Icon name="logo" size={18} /></span>
      <nav aria-label="Fil d’Ariane" class="crumbs">
        {#if atHome}
          <span class="muted">Atelier de modernisation</span>
        {:else}
          <button type="button" class="btn home" onclick={() => a.goHome()}>Mes projets</button>
          <Icon name="chevron" size={14} />
          <h1>{a.textTitle} <span class="sub">{a.stats.words.toLocaleString('fr-FR')} mots</span></h1>
        {/if}
      </nav>
    </div>
    <div class="actions">
      {#if !atHome}
        {#if a.saveNote}<span class="save"><span class="dot"></span>{a.saveNote}</span>{/if}
        <button type="button" class="btn" aria-pressed={a.side?.kind === 'export'} onclick={() => { a.side = a.side?.kind === 'export' ? null : { kind: 'export' }; a.rightOpen = true; }}>Exporter…</button>
        <button type="button" class="btn-primary" title="Télécharge le projet dans un fichier (.moderniser.json)" onclick={saveFile}>Enregistrer le projet</button>
      {/if}
    </div>
  </header>

  {#if a.notice}
    <div class="notice" role="status"><span>{a.notice}</span><button type="button" class="btn-ghost" onclick={() => (a.notice = '')}>Fermer</button></div>
  {/if}

  {#if a.analyseOpen && a.engine}<AnalyseDialog />{/if}
  {#if a.formsOpen && a.engine}<FormsDialog />{/if}

  <div class="cols">
    {#if !ready}
      <p class="loading">Chargement…</p>
    {:else if atHome}
      <Projects />
      {#if a.side}<RightPanel />{/if}
    {:else}
      {#if a.leftOpen}<LeftPanel />{/if}
      <TextView />
      {#if a.rightOpen}<RightPanel />{/if}
    {/if}
  </div>
</div>

<style>
  .app { height: 100vh; display: flex; flex-direction: column; }
  .top { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 24px; padding: 10px 20px; border-bottom: 1px solid var(--line); }
  .brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .logo { flex: none; width: 32px; height: 32px; border-radius: 8px; background: var(--blue); color: #fff; display: flex; align-items: center; justify-content: center; }
  .crumbs { display: flex; align-items: center; gap: 6px; font-size: 14px; min-width: 0; color: var(--muted); }
  .muted { color: var(--muted); }
  .home { flex: none; color: var(--ink); }
  h1 { margin: 0; font-size: 14px; font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sub { font-weight: 400; color: var(--muted); }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .save { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); margin-right: 4px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); }
  .notice { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 6px 20px; background: var(--again-bg); color: var(--again); font-size: 13px; border-bottom: 1px solid var(--again-line); }
  .cols { flex: 1; min-height: 0; display: flex; align-items: stretch; }
  @media (max-width: 899px) {
    .cols { flex-direction: column; }
  }
  .loading { margin: 48px auto; color: var(--muted); }
</style>
