<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import { download } from '../storage';
  import { FORMS_RULE, formKey, formsRule, harvest, incoherences, planFormsMerge, sortedForms, type FormsChoice, type FormsMergePlan } from '../../engine';
  import { contextOf, exportFormsTsv, parseFormLine, readForms } from '../../io';
  import Icon from './Icon.svelte';
  import { untrack } from 'svelte';

  type View = 'coherence' | 'relever' | 'table';
  const PAGE = 150;
  const fmt = (n: number) => n.toLocaleString('fr-FR');

  // ------------------------------------------------------------ formes du texte
  const found = $derived.by(() => {
    void a.rev;
    return a.textForms();
  });
  const bad = $derived(incoherences(found, a.forms));
  const fresh = $derived(harvest(found, a.forms, a.lexicon));
  const ruleList = $derived(formsRule(a.forms, a.doc!).list!);
  const nHere = $derived(ruleList.split('\n').filter(Boolean).length);
  // la règle déjà posée dans ce texte ne suit plus la table
  const stale = $derived.by(() => {
    void a.rev;
    const r = a.engine!.ruleDefs.find((x) => x.id === FORMS_RULE);
    return !!r && r.list !== ruleList;
  });

  let view = $state<View>(untrack(() => (bad.length ? 'coherence' : fresh.length ? 'relever' : 'table')));
  let shown = $state(PAGE);
  const go = (v: View) => {
    view = v;
    shown = PAGE;
  };
  const views = $derived([
    { id: 'coherence' as View, title: 'Cohérence', n: bad.length },
    { id: 'relever' as View, title: 'Relever dans le texte', n: fresh.length },
    { id: 'table' as View, title: 'La table', n: a.forms.size },
  ]);

  const ctx = (w: number) => {
    const c = contextOf(a.engine!, w, 8);
    const i = c.indexOf('[');
    const j = c.lastIndexOf(']');
    return { left: c.slice(0, i), word: c.slice(i + 1, j), right: c.slice(j + 1) };
  };
  function see(w: number) {
    a.formsOpen = false;
    a.select(w);
    a.scrollTo(a.doc!.wordBlock[w], w);
  }

  // ------------------------------------------------------------ relevé : cochées d'avance, les formes connues du lexique
  let picked = $state.raw(new Map<string, boolean>());
  const isOn = (h: { old: string; known: boolean }) => picked.get(h.old) ?? h.known;
  const chosen = $derived(fresh.filter(isOn));
  const pick = (old: string, on: boolean) => (picked = new Map(picked).set(old, on));
  const pickAll = (on: boolean) => (picked = new Map(fresh.map((h) => [h.old, on])));
  function add() {
    a.establish(chosen.map((h) => ({ old: h.old, forms: [h.form] })));
    picked = new Map();
  }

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

  const modal = (node: HTMLDialogElement) => {
    node.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      a.formsOpen = false;
    };
    node.addEventListener('cancel', onCancel);
    return () => {
      node.removeEventListener('cancel', onCancel);
      if (node.open) node.close();
    };
  };
</script>

{#snippet context(w: number)}
  {const c = $derived(ctx(w))}
  <button type="button" class="ctx serif" title="Voir dans le texte" onclick={() => see(w)}>…{c.left}<strong>{c.word}</strong>{c.right}…</button>
{/snippet}

{#snippet more(n: number)}
  {#if n > shown}<button type="button" class="btn-link" onclick={() => (shown += PAGE)}>Afficher la suite ({fmt(n - shown)})</button>{/if}
{/snippet}

<dialog class="dlg" aria-labelledby="formes-titre" {@attach modal}>
  <header class="head">
    <div>
      <h2 id="formes-titre" class="title">Formes établies</h2>
      <p class="note">Vos équivalences validées, communes à tous vos textes. Gardées dans ce navigateur.</p>
    </div>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer" onclick={() => (a.formsOpen = false)}><Icon name="close" /></button>
  </header>

  <nav class="tabs" aria-label="Formes établies">
    {#each views as v (v.id)}
      <button type="button" class="tab" aria-current={view === v.id ? 'page' : undefined} disabled={!!plan} onclick={() => go(v.id)}>{v.title} <span class="n">{fmt(v.n)}</span></button>
    {/each}
  </nav>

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
    {:else if view === 'coherence'}
      {#if bad.length}
        <p class="lead">Une même forme ancienne, modernisée de plusieurs façons ou autrement que dans la table.</p>
      {:else}
        <p class="note">Aucun écart parmi les mots déjà traités.</p>
      {/if}
      {#each bad.slice(0, shown) as b (b.old)}
        {const words = $derived(b.variants.flatMap((v) => v.words))}
        <section class="entry" aria-label={b.old}>
          <div class="erow">
            <span class="serif old">{b.old}{#if b.table.length}<span class="muted small"> · table : {b.table.join(' / ')}</span>{/if}</span>
            <button type="button" class="btn-link" title="Ajoute ces formes à la table : elles ne seront plus signalées" onclick={() => a.establish([{ old: b.old, forms: b.variants.map((v) => v.form) }])}>{b.variants.length > 1 ? 'Tout admettre' : 'Admettre'}</button>
          </div>
          {#each b.variants as v (v.form)}
            <div class="var">
              <span class="serif form">{v.form} <span class="muted small">×{fmt(v.words.length)}</span></span>
              {@render context(v.words[0])}
              {#if b.variants.length > 1}<button type="button" class="btn" title="Voir l'aperçu : tout ramener à cette forme" onclick={() => a.previewUnify(b.old, v.form, words)}>Unifier…</button>{/if}
            </div>
          {/each}
          {#each b.table.filter((f) => !b.variants.some((v) => v.form === f)) as f (f)}
            <div class="var">
              <span class="serif form">{f}</span><span class="muted small ctx">forme de la table</span>
              <button type="button" class="btn" title="Voir l'aperçu : tout ramener à cette forme" onclick={() => a.previewUnify(b.old, f, words)}>Unifier…</button>
            </div>
          {/each}
        </section>
      {/each}
      {@render more(bad.length)}
    {:else if view === 'relever'}
      {#if fresh.length}
        <p class="lead">Formes données dans ce texte, absentes de la table. Celles que le lexique connaît sont cochées.</p>
        <div class="tools">
          <button type="button" class="btn-link" onclick={() => pickAll(true)}>Tout cocher</button>
          <button type="button" class="btn-link" onclick={() => pickAll(false)}>Tout décocher</button>
        </div>
        {#each fresh.slice(0, shown) as h (h.old)}
          <div class="line">
            <label class="chk"><input type="checkbox" checked={isOn(h)} onchange={(e) => pick(h.old, (e.target as HTMLInputElement).checked)} /><span class="serif pair"><span class="muted">{h.old}</span> → <strong>{h.form}</strong> <span class="muted small">×{fmt(h.n)}{h.manual ? ' · à la main' : ''}{h.known ? '' : ' · hors lexique'}</span></span></label>
            {@render context(h.w)}
          </div>
        {/each}
        {@render more(fresh.length)}
      {:else}
        <p class="note">Rien à relever : seuls comptent les mots traités, sans proposition en attente.</p>
      {/if}
    {:else}
      <div class="bar">
        <input class="field" type="search" placeholder="Rechercher" aria-label="Rechercher dans la table" bind:value={q} />
        <form onsubmit={(e) => { e.preventDefault(); addLine(); }}>
          <input class="field" type="text" placeholder="ancienne = moderne" aria-label="Nouvelle équivalence" bind:value={line} />
          <button type="submit" class="btn" disabled={!line.trim()}>Ajouter</button>
        </form>
      </div>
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
        {#if view === 'table'}
          <label class="btn file">Importer…<input class="sr-only" type="file" accept=".tsv,.txt,.csv" onchange={onFile} /></label>
          <button type="button" class="btn" disabled={!a.forms.size} onclick={save}>Télécharger</button>
        {/if}
        {#if a.canUndoForms}<button type="button" class="btn-ghost" onclick={() => a.undoForms()}>Annuler le dernier changement</button>{/if}
      </div>
      <div class="btns">
        {#if view === 'relever'}<button type="button" class="btn-primary" disabled={!chosen.length} onclick={add}>Ajouter à la table ({fmt(chosen.length)})</button>{/if}
        {#if view === 'table'}<button type="button" class="btn-primary" disabled={!nHere && !stale} title="Ouvre l'aperçu ; rien n'est appliqué" onclick={() => a.proposeForms()}>Proposer dans ce texte ({fmt(nHere)})</button>{/if}
      </div>
    {/if}
  </footer>
</dialog>

<style>
  .dlg { width: min(920px, 94vw); height: min(780px, 90vh); padding: 0; border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 20px 60px rgba(20, 22, 26, 0.18); color: var(--ink); background: #fff; }
  .dlg[open] { display: flex; flex-direction: column; }
  .dlg::backdrop { background: rgba(26, 28, 32, 0.35); }
  .head { flex: none; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 18px 24px 10px; }
  .title { margin: 0 0 4px; font-family: var(--serif); font-weight: 500; font-size: 24px; }
  .head .note { margin: 0; }
  .tabs { flex: none; display: flex; flex-wrap: wrap; gap: 4px 22px; padding: 0 24px; border-bottom: 1px solid var(--line); }
  .tab { border: 0; background: transparent; padding: 8px 0; font-size: 13px; color: var(--muted); border-bottom: 2px solid transparent; }
  .tab[aria-current='page'] { color: var(--ink); font-weight: 600; border-bottom-color: var(--blue); }
  .n { font-weight: 400; color: var(--muted); }
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 24px; }
  .lead { margin: 0 0 10px; color: var(--ink-2); line-height: 1.5; }
  .entry { padding: 10px 0; border-top: 1px solid var(--line-2); }
  .erow { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
  .old { font-size: 18px; }
  .var, .line { display: flex; align-items: center; gap: 12px; min-height: 40px; }
  .var { padding-left: 16px; }
  .line { border-top: 1px solid var(--line-2); padding: 3px 0; }
  .form { flex: 0 0 190px; font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
  .pair { font-size: 16px; overflow-wrap: anywhere; }
  .line > .pair { flex: 1; min-width: 0; }
  .chk { flex: 0 0 340px; display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .chk input { width: 16px; height: 16px; margin: 0; flex: none; accent-color: var(--blue); }
  .ctx { flex: 1; min-width: 0; border: 0; background: transparent; padding: 0; text-align: left; font-size: 14px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  button.ctx:hover { text-decoration: underline; }
  .muted { color: var(--muted); font-weight: 400; }
  .small { font-size: 12px; font-family: var(--sans); }
  .got { margin: 0 6px 0 14px; }
  .src { flex: 0 1 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tools { display: flex; gap: 12px; }
  .bar { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
  .bar > .field { flex: 0 1 240px; }
  .bar form { display: flex; gap: 8px; flex: 0 1 360px; }
  .file { cursor: pointer; }
  .file:focus-within { outline: 2px solid var(--blue); outline-offset: 2px; }
  .segs { flex: none; }
  .foot { flex: none; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 24px; border-top: 1px solid var(--line); min-height: 61px; }
  .btns { display: flex; gap: 8px; }
</style>
