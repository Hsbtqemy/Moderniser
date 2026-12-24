<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import { download } from '../storage';
  import { formKey, planFormsMerge, sortedForms, type FormsChoice, type FormsMergePlan, type GridDef } from '../../engine';
  import { exportFormsTsv, parseFormLine, readForms } from '../../io';
  import GridEditor from './GridEditor.svelte';
  import Modal from './Modal.svelte';

  const PAGE = 150;
  const fmt = (n: number) => n.toLocaleString('fr-FR');
  let shown = $state(PAGE);

  // ------------------------------------------------------------ table
  let q = $state('');
  let line = $state('');
  let err = $state('');
  const rows = $derived.by(() => {
    const k = formKey(q.trim());
    const all = sortedForms(a.forms);
    return k ? all.filter((e) => e.old.includes(k) || e.forms.some((f) => formKey(f).includes(k))) : all;
  });
  function addLine() {
    const e = parseFormLine(line);
    err = e ? '' : 'Écrire « ancienne = moderne », ou « ancienne = moderne / variante ».';
    if (!e) return;
    a.establish([e], false);
    line = '';
  }
  // saisie par genre et nombre : la grille donne plusieurs lignes d'un coup
  let asGrid = $state(false);
  let grid = $state.raw<GridDef | undefined>(undefined);
  let gridList = $state('');
  const gridItems = $derived(gridList.split('\n').map(parseFormLine).filter((x) => x !== null));
  function addGrid() {
    a.establish(gridItems, false);
    asGrid = false;
    grid = undefined;
    gridList = '';
  }
  // la règle que la table donne dans ce texte
  const here = $derived(a.formsRuleHere);
  const nHere = $derived((here?.list ?? '').split('\n').filter(Boolean).length);
  const save = () => download('formes-etablies.tsv', exportFormsTsv(a.forms), 'text/tab-separated-values;charset=utf-8');

  // ------------------------------------------------------------ import : les désaccords se règlent avant la fusion
  let plan = $state.raw<FormsMergePlan | null>(null);
  let ignored = $state(0);
  let choices = $state.raw(new Map<string, FormsChoice>());
  const CHOICES: Array<{ id: FormsChoice; label: string }> = [
    { id: 'mine', label: 'Garder' },
    { id: 'theirs', label: 'Remplacer' },
    { id: 'both', label: 'Les deux' },
  ];
  const changes = $derived(plan ? plan.added.length + plan.conflicts.filter((c) => (choices.get(c.old) ?? 'mine') !== 'mine').length : 0);
  async function onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    if (!f) return;
    err = '';
    try {
      const r = readForms(new Uint8Array(await f.arrayBuffer()));
      ignored = r.ignored;
      choices = new Map();
      plan = planFormsMerge(a.forms, r.table);
    } catch (x) {
      err = (x as Error).message;
    } finally {
      input.value = '';
    }
  }
  function merge() {
    if (plan) a.mergeForms(plan, choices);
    plan = null;
  }
</script>

{#snippet more(n: number)}
  {#if n > shown}<button type="button" class="btn-link" onclick={() => (shown += PAGE)}>Afficher la suite ({fmt(n - shown)})</button>{/if}
{/snippet}

<Modal title="Formes établies" onclose={() => (a.formsOpen = false)}>
  {#snippet note()}Vos équivalences validées, communes à tous vos textes. Gardées dans ce navigateur.{/snippet}
  <div class="body">
    {#if plan}
      <p class="lead">{fmt(plan.added.length)} nouvelle(s), {fmt(plan.same)} déjà dans la table, {fmt(plan.conflicts.length)} en désaccord{ignored ? ', ' + fmt(ignored) + ' ligne(s) illisible(s) laissée(s) de côté' : ''}.</p>
      {#each plan.conflicts.slice(0, shown) as c (c.old)}
        <div class="line">
          <span class="serif pair"><span class="muted">{c.old}</span> → <strong>{c.mine.join(' / ')}</strong><span class="muted small got">reçu :</span>{c.theirs.join(' / ')}</span>
          <div class="segs" role="group" aria-label={'Désaccord sur ' + c.old}>
            {#each CHOICES as ch (ch.id)}
              <button type="button" class="seg" aria-pressed={(choices.get(c.old) ?? 'mine') === ch.id} onclick={() => (choices = new Map(choices).set(c.old, ch.id))}>{ch.label}</button>
            {/each}
          </div>
        </div>
      {/each}
      {@render more(plan.conflicts.length)}
    {:else}
      <div class="bar">
        <input class="field" type="search" placeholder="Rechercher" aria-label="Rechercher dans la table" bind:value={q} />
        <form onsubmit={(e) => { e.preventDefault(); addLine(); }}>
          <input class="field" type="text" placeholder="ancienne = moderne" aria-label="Nouvelle équivalence" bind:value={line} />
          <button type="submit" class="btn" disabled={!line.trim()}>Ajouter</button>
        </form>
      </div>
      {#if asGrid}
        <div class="grid">
          <GridEditor {grid} oninput={(p) => { grid = p.grid; gridList = p.list ?? ''; }} onchange={() => {}} onlines={() => (asGrid = false)} />
          <button type="button" class="btn" disabled={!gridItems.length} onclick={addGrid}>Ajouter à la table ({fmt(gridItems.length)})</button>
        </div>
      {:else}
        <button type="button" class="btn-link" onclick={() => (asGrid = true)}>Saisir par genre et nombre</button>
      {/if}
      {#each rows.slice(0, shown) as e (e.old)}
        <div class="line">
          <span class="serif pair"><span class="muted">{e.old}</span> → <strong>{e.forms.join(' / ')}</strong></span>
          <span class="src muted small" title={e.src?.join(' ; ')}>{e.src?.join(' ; ') ?? ''}</span>
          <button type="button" class="btn-link" aria-label={'Retirer ' + e.old} onclick={() => a.removeForms(e.old)}>Retirer</button>
        </div>
      {:else}
        <p class="note">{a.forms.size ? 'Aucun résultat.' : 'La table est vide.'}</p>
      {/each}
      {@render more(rows.length)}
    {/if}
    {#if err}<p class="note bad" role="alert">{err}</p>{/if}
  </div>

  <footer class="foot">
    {#if plan}
      <span></span>
      <div class="btns">
        <button type="button" class="btn" onclick={() => (plan = null)}>Annuler</button>
        <button type="button" class="btn-primary" disabled={!changes} onclick={merge}>Fusionner ({fmt(changes)})</button>
      </div>
    {:else}
      <div class="btns">
          <label class="btn file">Importer…<input class="sr-only" type="file" accept=".tsv,.txt,.csv" onchange={onFile} /></label>
          <button type="button" class="btn" disabled={!a.forms.size} onclick={save}>Télécharger</button>
        {#if a.canUndoForms}<button type="button" class="btn-ghost" onclick={() => a.undoForms()}>Annuler le dernier changement</button>{/if}
      </div>
      <div class="btns">
        {#if here}<label class="chk"><input type="checkbox" checked={!here.off} onchange={(e) => a.useForms((e.target as HTMLInputElement).checked)} />Proposer dans ce texte ({fmt(nHere)})</label>{/if}
      </div>
    {/if}
  </footer>
</Modal>

<style>
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 24px; }
  .lead { margin: 0 0 10px; color: var(--ink-2); line-height: 1.5; }
  .line { display: flex; align-items: center; gap: 12px; min-height: 40px; border-top: 1px solid var(--line-2); padding: 3px 0; }
  .pair { font-size: 16px; overflow-wrap: anywhere; }
  .line > .pair { flex: 1; min-width: 0; }
  .chk { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
  .chk input { accent-color: var(--blue); }
  .grid { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; max-width: 480px; padding-bottom: 12px; }
  .muted { color: var(--muted); font-weight: 400; }
  .small { font-size: 12px; font-family: var(--sans); }
  .got { margin: 0 6px 0 14px; }
  .src { flex: 0 1 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
  .bar > .field { flex: 0 1 240px; }
  .bar form { display: flex; gap: 8px; flex: 0 1 360px; }
  .file { cursor: pointer; }
  .file:focus-within { outline: 2px solid var(--blue); outline-offset: 2px; }
  .segs { flex: none; }
  .foot { flex: none; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 24px; border-top: 1px solid var(--line); min-height: 61px; }
  .btns { display: flex; gap: 8px; }
</style>
