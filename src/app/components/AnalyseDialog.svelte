<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import { analyse, bestVersion, CATALOG, defaultSelection, findJoins, findSplits, joinRules, newCache, pairText, rulesFor, splitRules, STEPS, worthIt, worthShowing, autoLabel, type Analysis, type CatalogEntry, type JoinEx, type Selection, type SplitEx, type Step } from '../../engine';
  import { contextOf } from '../../io';
  import Icon from './Icon.svelte';
  import { untrack } from 'svelte';

  // ------------------------------------------------------------ analyse
  // Le questionnaire ne fait qu'écrire des règles : rien n'est appliqué au texte.

  const cache = newCache();
  let sel = $state.raw<Selection>({ chosen: new Map(), exc: new Map() });
  let ready = $state(false);
  const lexReady = $derived(a.lexicon.size > 0 && a.lexiconStatus !== 'chargement');

  const existing = () => {
    void a.rev;
    return a.engine?.ruleDefs ?? [];
  };
  // mots corrigés à la main : aucune règle n'y touchera, l'analyse les laisse de côté (lu une fois, à l'ouverture)
  const done = untrack(() => new Set(a.engine?.manualWords() ?? []));
  const nExisting = untrack(() => (a.engine?.ruleDefs ?? []).filter((r) => !r.off).length);
  const run = (s: Selection): Analysis => analyse(a.engine!.doc, a.lexicon, existing(), s, CATALOG, cache, done);

  // réponses par défaut : chacune est mesurée après les précédentes
  function defaults() {
    sel = defaultSelection(a.engine!.doc, a.lexicon, existing(), CATALOG, cache, done);
    ready = true;
  }
  // calcul différé d'un instant, pour afficher « Analyse du texte… » ; annulé si la fenêtre se ferme avant
  $effect(() => {
    if (!lexReady || ready) return;
    const t = setTimeout(defaults, 0);
    return () => clearTimeout(t);
  });

  const an = $derived(ready ? run(sel) : null);

  // ------------------------------------------------------------ étapes
  type View = Step | 'fin';
  const VIEWS: Array<{ id: View; title: string }> = [...STEPS.map((s) => ({ id: s.id as View, title: s.title })), { id: 'fin', title: 'Récapitulatif' }];
  let view = $state<View>('car');
  const vIndex = $derived(VIEWS.findIndex((v) => v.id === view));

  // un caractère ancien est montré dès qu'il est dans le texte ; le reste, s'il y a quelque chose à y gagner
  const visible = (step: Step): CatalogEntry[] => (an ? CATALOG.filter((e) => e.step === step && (an.present.has(e.id) || sel.chosen.has(e.id) || an.evals.get(e.id)!.some((ev) => (step === 'car' ? ev.touched > 0 : worthShowing(ev))))) : []);
  const entries = $derived(view === 'fin' ? [] : visible(view));

  // ------------------------------------------------------------ réponses
  function setChosen(id: string, vi: number | undefined) {
    const chosen = new Map(sel.chosen);
    const exc = new Map(sel.exc);
    if (vi === undefined) {
      chosen.delete(id);
      exc.delete(id);
    } else {
      chosen.set(id, vi);
      // exceptions proposées : les formes que cette version abîmerait
      const ev = an?.evals.get(id)?.[vi];
      if (ev?.losses.length) exc.set(id, new Set(ev.losses.map((x) => x.from.toLowerCase())));
      else exc.delete(id);
    }
    sel = { chosen, exc };
  }
  function setExc(id: string, on: boolean) {
    const exc = new Map(sel.exc);
    const vi = sel.chosen.get(id);
    const ev = vi === undefined ? undefined : an?.evals.get(id)?.[vi];
    if (on && ev) exc.set(id, new Set(ev.losses.map((x) => x.from.toLowerCase())));
    else exc.delete(id);
    sel = { chosen: sel.chosen, exc };
  }

  // jonctions : cherchées dans le texte tel que les propositions retenues le laissent
  const forms = $derived(an?.finalForms);
  const joins = $derived(forms ? findJoins(a.engine!.doc, a.lexicon, forms, existing(), done) : null);
  let keepJoins = $state({ sure: true, each: true });
  const JOIN_GROUPS = [
    { id: 'sure', title: 'Liés aujourd’hui' },
    { id: 'each', title: 'Liés ou séparés selon le sens, au cas par cas' },
  ] as const;

  // mots collés : reconnus au même endroit, mais la règle passe la première
  const splits = $derived(an ? findSplits(a.engine!.doc, a.lexicon, an, done) : null);
  let keepSplits = $state({ sure: true, each: true });
  const SPLIT_GROUPS = [
    { id: 'sure', title: 'Mots collés' },
    { id: 'each', title: 'Collés ou non selon le sens, au cas par cas' },
  ] as const;

  const specs = $derived(an && joins && splits ? [...splitRules(splits, keepSplits), ...rulesFor(an, sel), ...joinRules(joins, keepJoins)] : []);
  const remaining = $derived(an ? (splits && keepSplits.sure ? an.remaining.filter((x) => !splits.cut.has(x.orig)) : an.remaining) : []);
  const nCapital = $derived(an ? remaining.filter((x) => /^\p{Lu}/u.test(x.orig)).length : 0);

  function create() {
    if (!specs.length) return;
    a.createRules(specs);
    a.analyseOpen = false;
  }

  // ------------------------------------------------------------ affichage
  const fmt = (n: number) => n.toLocaleString('fr-FR');
  const ctx = (w: number) => {
    const c = contextOf(a.engine!, w, 5);
    const i = c.indexOf('[');
    const j = c.lastIndexOf(']');
    return { left: c.slice(0, i), word: c.slice(i + 1, j), right: c.slice(j + 1) };
  };
  const chip = (x: { from: string; to: string; n: number }) => x.from + ' → ' + x.to;
  const joinChip = (x: JoinEx) => pairText(x) + ' → ' + x.forms[0] + (x.n > 1 ? ' ×' + fmt(x.n) : '');
  const splitChip = (x: SplitEx) => x.from + ' → ' + x.forms[0] + (x.n > 1 ? ' ×' + fmt(x.n) : '');
  const charName = (c: string) => (/\p{M}/u.test(c) ? '◌' + c : c);
  const ctxText = (w: number) => {
    const c = ctx(w);
    return '… ' + c.left + c.word + c.right + ' …';
  };
  const NUMS = '+ : occurrences qui deviennent des mots du lexique moderne · − : occurrences de mots modernes que la règle abîmerait';
  const list = (xs: Array<{ from: string; n: number }>, max: number) => xs.slice(0, max).map((x) => x.from + (x.n > 1 ? ' ×' + x.n : '')).join(', ');

  // listes dépliées (formes abîmées, formes non reconnues), par entrée
  let open = $state.raw(new Set<string>());
  const toggle = (k: string) => {
    const s = new Set(open);
    if (s.has(k)) s.delete(k);
    else s.add(k);
    open = s;
  };
  const presentHere = $derived(entries.filter((e) => an?.present.has(e.id)));

  // ------------------------------------------------------------ fenêtre modale
  const modal = (node: HTMLDialogElement) => {
    node.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      a.analyseOpen = false;
    };
    node.addEventListener('cancel', onCancel);
    return () => {
      node.removeEventListener('cancel', onCancel);
      if (node.open) node.close();
    };
  };
</script>

{#snippet group(id: string, title: string, n: number, xs: Array<{ w: number; text: string }>, checked: boolean, keep: (on: boolean) => void)}
  {const all = $derived(open.has(id))}
  {#if xs.length}
    <section class="entry">
      <div class="erow">
        <label class="chk"><input type="checkbox" {checked} onchange={(e) => keep((e.target as HTMLInputElement).checked)} /><span class="name">{title}</span></label>
        <span class="nums" title="Occurrences dans le texte">{fmt(n)}</span>
      </div>
      <p class="forms serif wrap">{#each all ? xs : xs.slice(0, 8) as x, k (k)}{#if k}{' · '}{/if}<span title={ctxText(x.w)}>{x.text}</span>{/each}</p>
      {#if xs.length > 8}<div class="meta"><button type="button" class="btn-link small" aria-expanded={all} onclick={() => toggle(id)}>{all ? 'moins' : 'toutes (' + fmt(xs.length) + ')'}</button></div>{/if}
    </section>
  {/if}
{/snippet}

<dialog class="dlg" aria-labelledby="analyse-titre" {@attach modal}>
  <header class="head">
    <div>
      <h2 id="analyse-titre" class="title">Analyser le texte</h2>
      <p class="note">Rien n'est appliqué au texte.{#if nExisting}{' '}Le texte est analysé tel que vos {fmt(nExisting)} règles le laissent{done.size ? ', sans les ' + fmt(done.size) + ' mots corrigés à la main' : ''}.{/if}</p>
    </div>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer sans créer de règle" onclick={() => (a.analyseOpen = false)}><Icon name="close" /></button>
  </header>

  <nav class="steps" aria-label="Étapes">
    {#each VIEWS as v, i (v.id)}
      <button type="button" class="stp" aria-current={view === v.id ? 'step' : undefined} disabled={!an} onclick={() => (view = v.id)}><span class="k">{i + 1}</span>{v.title}</button>
    {/each}
  </nav>

  <div class="body">
    {#if a.lexiconStatus === 'erreur' || (a.lexiconStatus === 'pret' && !a.lexicon.size)}
      <p class="note bad">Aucun lexique : l'analyse en a besoin. Rechargez la page, ou chargez-en un depuis l'onglet Profils.</p>
    {:else if !lexReady}
      <p class="note">Le lexique se charge : l'analyse commence dès qu'il est prêt.</p>
    {:else if !an}
      <p class="note">Analyse du texte…</p>
    {:else if view === 'fin'}
      <p class="lead">{specs.length ? fmt(specs.length) + (specs.length > 1 ? ' règles seront créées' : ' règle sera créée') + ', dans cet ordre :' : (nExisting ? 'Rien de nouveau à proposer : vos règles couvrent déjà ce que l’assistant sait repérer.' : 'Aucune règle retenue.')}</p>
      {#if specs.length}
        <ol class="recap">
          {#each specs as r, i (i)}
            <li><span class="serif">{r.name ?? autoLabel({ ...r, id: '' })}</span>{#if r.kind === 'join' || r.kind === 'list'}<span class="note">{' · ' + (r.list ?? '').split('\n').length + ' formes'}</span>{/if}{#if r.exc?.length}<span class="note">{' · ' + r.exc.length + ' exception(s)'}</span>{/if}{#if r.choice === 'each'}<span class="note">{' · au cas par cas'}</span>{/if}</li>
          {/each}
        </ol>
      {/if}
      <h3 class="kicker">Restera à traiter à la main</h3>
      <p class="note">{fmt(remaining.length)} forme(s) inconnues du lexique{nCapital ? ', dont ' + fmt(nCapital) + ' avec majuscule (noms propres ?)' : ''}. Les plus fréquentes :</p>
      <p class="forms serif">{remaining.filter((x) => !/^\p{Lu}/u.test(x.orig)).slice(0, 40).map((x) => x.from + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}</p>
    {:else if view === 'jonctions'}
      {#if !joins?.sure.length && !joins?.each.length && !splits?.sure.length && !splits?.each.length}<p class="note">Rien de nouveau à proposer à cette étape pour ce texte.</p>{/if}
      {#each SPLIT_GROUPS as g (g.id)}
        {@render group('s' + g.id, g.title, splits![g.id === 'sure' ? 'sureN' : 'eachN'], splits![g.id].map((x) => ({ w: x.w, text: splitChip(x) })), keepSplits[g.id], (on) => (keepSplits[g.id] = on))}
      {/each}
      {#each JOIN_GROUPS as g (g.id)}
        {@render group('j' + g.id, g.title, joins![g.id === 'sure' ? 'sureN' : 'eachN'], joins![g.id].map((x) => ({ w: x.w, text: joinChip(x) })), keepJoins[g.id], (on) => (keepJoins[g.id] = on))}
      {/each}
    {:else}
      {#if view === 'car'}
        {const odd = $derived(an.chars.filter((c) => !c.handled))}
        {#if odd.length}
          <div class="odd">
            <span class="kicker">Autres caractères, à traiter par vos propres règles</span>
            <p class="forms">{#each odd.slice(0, 16) as c (c.c)}{const cx = $derived(ctx(c.w))}<span class="oc"><strong class="serif">{charName(c.c)}</strong> ×{fmt(c.n)} <span class="serif muted">dans « {cx.word} »</span></span>{/each}</p>
          </div>
        {/if}
      {/if}
      {#if entries.length === presentHere.length}
        <p class="note">Rien de nouveau à proposer à cette étape pour ce texte.</p>
      {/if}
      {#each entries.filter((e) => !an.present.has(e.id)) as entry (entry.id)}
        {const evs = $derived(an.evals.get(entry.id)!)}
        {const vi = $derived(sel.chosen.get(entry.id))}
        {const shown = $derived(evs[vi ?? bestVersion(evs)])}
        <section class="entry">
          <div class="erow">
            <label class="chk"><input type="checkbox" checked={vi !== undefined} onchange={(e) => setChosen(entry.id, (e.target as HTMLInputElement).checked ? bestVersion(evs) : undefined)} /><span class="name">{entry.title}</span>{#if entry.versions.length === 1}<span class="rule">{entry.versions[0].label}</span>{/if}</label>
            {#if entry.versions.length === 1}<span class="nums" title={NUMS}><span class={{ gain: worthIt(shown) }}>+{fmt(shown.gainN)}</span>{#if shown.lossN}<span class="lossn">−{fmt(shown.lossN)}</span>{/if}</span>{/if}
          </div>
          {#if entry.versions.length > 1}
            <div class="versions" role="radiogroup" aria-label={'Version : ' + entry.title}>
              {#each entry.versions as v, k (k)}
                <label class="ver"><input type="radio" name={'v-' + entry.id} checked={(vi ?? bestVersion(evs)) === k} onchange={() => setChosen(entry.id, k)} /><span>{v.label}</span><span class="nums" title={NUMS}><span class={{ gain: worthIt(evs[k]) }}>+{fmt(evs[k].gainN)}</span>{#if evs[k].lossN}<span class="lossn">−{fmt(evs[k].lossN)}</span>{/if}</span></label>
              {/each}
            </div>
          {/if}
          {#if shown.gains.length}
            <p class="forms serif">{#each shown.gains.slice(0, 4) as x, k (k)}{#if k}{' · '}{/if}<span title={ctxText(x.w)}>{chip(x)}{x.n > 1 ? ' ×' + x.n : ''}</span>{/each}{shown.gains.length > 4 ? ' · …' : ''}</p>
          {/if}
          {#if shown.losses.length || shown.others}
            <div class="meta">
              {#if shown.losses.length}
                {const more = $derived(shown.losses.length > 4)}
                {#if vi !== undefined}
                  <label class="chk small"><input type="checkbox" checked={sel.exc.has(entry.id)} onchange={(e) => setExc(entry.id, (e.target as HTMLInputElement).checked)} /><span>Ne pas toucher : <span class="serif">{list(shown.losses, open.has('l' + entry.id) ? 999 : 4)}</span></span></label>
                {:else}
                  <span class="small warn">Abîmerait : <span class="serif">{list(shown.losses, open.has('l' + entry.id) ? 999 : 4)}</span></span>
                {/if}
                {#if more}<button type="button" class="btn-link small" aria-expanded={open.has('l' + entry.id)} onclick={() => toggle('l' + entry.id)}>{open.has('l' + entry.id) ? 'moins' : '… (' + fmt(shown.losses.length) + ')'}</button>{/if}
              {/if}
              {#if shown.others}<button type="button" class="btn-link small muted" aria-expanded={open.has('o' + entry.id)} onclick={() => toggle('o' + entry.id)} title="Formes changées sans devenir des mots du lexique">{fmt(shown.others)} non reconnue{shown.others > 1 ? 's' : ''}</button>{/if}
            </div>
            {#if open.has('o' + entry.id)}<p class="forms small-forms serif">{shown.othersEx.map((x) => chip(x) + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}{shown.others > shown.othersEx.length ? ' · …' : ''}</p>{/if}
          {/if}
        </section>
      {/each}
      {#if presentHere.length}<p class="note present">Déjà dans vos règles : {presentHere.map((e) => e.title).join(', ')}.</p>{/if}
    {/if}
  </div>

  <footer class="foot">
    <span class="note" title={NUMS}>{an ? '+ devenues reconnues · − abîmées · ' + fmt(an.words) + ' mots, ' + fmt(an.unknown) + ' formes inconnues' : ''}</span>
    <div class="btns">
      <button type="button" class="btn" disabled={vIndex <= 0} onclick={() => (view = VIEWS[vIndex - 1].id)}>Précédent</button>
      {#if view !== 'fin'}
        <button type="button" class="btn-primary" disabled={!an} onclick={() => (view = VIEWS[vIndex + 1].id)}>Suivant</button>
      {:else}
        <button type="button" class="btn-primary" disabled={!specs.length} onclick={create}>Créer {specs.length > 1 ? 'les ' + specs.length + ' règles' : 'la règle'}</button>
      {/if}
    </div>
  </footer>
</dialog>

<style>
  .dlg { width: min(920px, 94vw); height: min(780px, 90vh); padding: 0; border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 20px 60px rgba(20, 22, 26, 0.18); color: var(--ink); background: #fff; }
  .dlg[open] { display: flex; flex-direction: column; }
  .dlg::backdrop { background: rgba(26, 28, 32, 0.35); }
  .head { flex: none; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 18px 24px 10px; }
  .title { margin: 0 0 4px; font-family: var(--serif); font-weight: 500; font-size: 24px; }
  .head .note { margin: 0; max-width: 60ch; }
  .steps { flex: none; display: flex; flex-wrap: wrap; gap: 4px 18px; padding: 0 24px 10px; border-bottom: 1px solid var(--line); }
  .stp { display: flex; align-items: center; gap: 6px; border: 0; background: transparent; padding: 6px 0; font-size: 13px; color: var(--muted); border-bottom: 2px solid transparent; }
  .stp[aria-current='step'] { color: var(--ink); font-weight: 600; border-bottom-color: var(--blue); }
  .k { display: inline-flex; width: 18px; height: 18px; border-radius: 50%; align-items: center; justify-content: center; font-size: 11px; background: var(--seg); color: var(--ink-2); }
  .stp[aria-current='step'] .k { background: var(--blue); color: #fff; }
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 24px; }
  .lead { margin: 0 0 12px; color: var(--ink-2); line-height: 1.5; }
  .entry { padding: 10px 0; border-top: 1px solid var(--line-2); display: flex; flex-direction: column; gap: 3px; }
  .entry:first-child { border-top: 0; padding-top: 0; }
  .erow { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 16px; }
  .name { font-weight: 600; }
  .chk { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .chk input, .ver input { width: 16px; height: 16px; margin: 0; accent-color: var(--blue); }
  .chk.small { font-size: 13px; color: var(--ink-2); }
  .meta .chk { align-items: flex-start; }
  .meta .chk input { margin-top: 2px; flex: none; }
  .rule { font-size: 13px; color: var(--muted); }
  .nums { display: inline-flex; gap: 8px; font-size: 13px; font-variant-numeric: tabular-nums; color: var(--muted); white-space: nowrap; }
  .gain { color: var(--green); }
  .lossn { color: var(--again); }
  .meta { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; padding-left: 24px; font-size: 13px; }
  .meta .serif { font-size: 15px; }
  .small { font-size: 13px; }
  .present { margin-top: 12px; }
  .versions { display: flex; flex-direction: column; gap: 2px; padding-left: 24px; }
  .ver { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
  .ver .nums { margin-left: auto; }
  .entry > .forms { padding-left: 24px; margin: 0; }
  .forms { font-size: 16px; line-height: 1.5; margin: 2px 0; overflow-wrap: anywhere; }
  .entry > .forms:not(.small-forms):not(.wrap) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .small-forms { font-size: 14px; color: var(--ink-2); }
  .odd { padding-bottom: 12px; }
  .oc { display: inline-block; margin-right: 16px; font-size: 13px; }
  .oc strong { font-size: 18px; }
  .muted { color: var(--muted); }
  .recap { margin: 0 0 12px; padding-left: 22px; display: flex; flex-direction: column; gap: 4px; }
  .recap .serif { font-size: 16px; }
  .foot { flex: none; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 24px; border-top: 1px solid var(--line); }
  .btns { display: flex; gap: 8px; }
</style>
