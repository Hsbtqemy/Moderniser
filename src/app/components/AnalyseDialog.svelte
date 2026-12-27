<script lang="ts">
  import { count, fmt } from '../format';
  import { atelier as a } from '../state.svelte';
  import { analyse, bestVersion, CATALOG, defaultSelection, findJoins, findSplits, joinRules, splitRules, newCache, pairText, rulesFor, STEPS, worthIt, worthShowing, type Analysis, type CatalogEntry, type JoinEx, type Selection, type SplitEx, type Step, toKeep } from '../../engine';
  import { contextParts } from '../../io';
  import Modal from './Modal.svelte';
  import SectionHead from './SectionHead.svelte';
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

  // ------------------------------------------------------------ rubriques
  // un caractère ancien est montré dès qu'il est dans le texte ; le reste, s'il y a quelque chose à y gagner
  const visible = (step: Step): CatalogEntry[] => (an ? CATALOG.filter((e) => e.step === step && (an.present.has(e.id) || sel.chosen.has(e.id) || an.evals.get(e.id)!.some((ev) => (step === 'car' ? ev.touched > 0 : worthShowing(ev))))) : []);
  const sections = $derived(STEPS.filter((s) => s.id !== 'jonctions').map((s) => ({ ...s, entries: visible(s.id).filter((e) => !an!.present.has(e.id)) })));
  const odd = $derived(an ? an.chars.filter((c) => !c.handled) : []);

  // ------------------------------------------------------------ réponses
  function setChosen(id: string, vi: number | undefined) {
    const chosen = new Map(sel.chosen);
    const exc = new Map(sel.exc);
    if (vi === undefined) {
      chosen.delete(id);
      exc.delete(id);
    } else {
      chosen.set(id, vi);
      exc.delete(id);
      // exceptions proposées : les formes que cette version abîmerait, sur le coup ou au bout des autres
      const xs = toKeep(run({ chosen, exc }), id, vi);
      if (xs.length) exc.set(id, new Set(xs.map((x) => x.from.toLowerCase())));
    }
    sel = { chosen, exc };
  }
  /** Toute une rubrique : les exceptions se jugent une fois tout coché. */
  function setSection(entries: readonly CatalogEntry[], on: boolean) {
    const chosen = new Map(sel.chosen);
    const exc = new Map(sel.exc);
    const added = on ? entries.filter((e) => !chosen.has(e.id)) : [];
    for (const e of added) chosen.set(e.id, bestVersion(an!.evals.get(e.id)!));
    if (!on) for (const e of entries) {
      chosen.delete(e.id);
      exc.delete(e.id);
    }
    if (added.length) {
      const next = run({ chosen, exc: new Map(exc) });
      for (const e of added) {
        const xs = toKeep(next, e.id, chosen.get(e.id)!);
        if (xs.length) exc.set(e.id, new Set(xs.map((x) => x.from.toLowerCase())));
      }
    }
    sel = { chosen, exc };
  }
  function setExc(id: string, on: boolean) {
    const exc = new Map(sel.exc);
    const vi = sel.chosen.get(id);
    if (on && an && vi !== undefined) exc.set(id, new Set(toKeep(an, id, vi).map((x) => x.from.toLowerCase())));
    else exc.delete(id);
    sel = { chosen: sel.chosen, exc };
  }

  // jonctions : cherchées dans le texte tel que les propositions retenues le laissent
  const forms = $derived(an?.finalForms);
  const joins = $derived(forms ? findJoins(a.engine!.doc, a.lexicon, forms, existing(), done) : null);
  let keepJoins = $state({ sure: true, each: true });

  // mots collés : cherchés au bout des propositions, mais leurs règles passent les premières
  const splits = $derived(an ? findSplits(a.engine!.doc, a.lexicon, an, done) : null);
  let keepSplits = $state({ sure: true, each: true });

  const specs = $derived(an && joins && splits ? [...splitRules(splits, keepSplits), ...rulesFor(an, sel), ...joinRules(joins, keepJoins)] : []);
  const remaining = $derived(an && splits && keepSplits.sure ? an.remaining.filter((x) => !splits.cut.has(x.orig)) : (an?.remaining ?? []));
  const nCapital = $derived(an ? remaining.filter((x) => /^\p{Lu}/u.test(x.orig)).length : 0);

  function create() {
    if (!specs.length) return;
    a.createRules(specs);
    a.analyseOpen = false;
  }

  // ------------------------------------------------------------ affichage
  const ctx = (w: number) => contextParts(a.engine!, w, 5);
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
  const present = $derived(an ? CATALOG.filter((e) => an.present.has(e.id)) : []);
  const links = $derived((joins ? joins.sure.length + joins.each.length : 0) + (splits ? splits.sure.length + splits.each.length : 0));
  const linkKeeps = $derived([joins?.sure.length && keepJoins.sure, joins?.each.length && keepJoins.each, splits?.sure.length && keepSplits.sure, splits?.each.length && keepSplits.each].filter((x) => typeof x === 'boolean'));
  function setLinks(on: boolean) {
    keepJoins = { sure: on, each: on };
    keepSplits = { sure: on, each: on };
  }
  const nothing = $derived(!odd.length && !sections.some((s) => s.entries.length) && !links);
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

{#snippet proposal(an: Analysis, entry: CatalogEntry)}
  {const evs = $derived(an.evals.get(entry.id)!)}
  {const vi = $derived(sel.chosen.get(entry.id))}
  {const shown = $derived(evs[vi ?? bestVersion(evs)])}
  {const kept = $derived(toKeep(an, entry.id, vi ?? bestVersion(evs)))}
  <section class="entry">
    <div class="erow">
      <label class="chk"><input type="checkbox" checked={vi !== undefined} onchange={(e) => setChosen(entry.id, (e.target as HTMLInputElement).checked ? bestVersion(evs) : undefined)} /><span class="name">{entry.title}</span>{#if entry.versions.length === 1}<span class="rule">{entry.versions[0].label}</span>{/if}</label>
      {#if entry.versions.length === 1}<span class="nums" title={NUMS}><span class={{ gain: worthIt(shown, entry.wide) }}>+{fmt(shown.gainN)}</span>{#if shown.lossN}<span class="lossn">−{fmt(shown.lossN)}</span>{/if}</span>{/if}
    </div>
    {#if entry.versions.length > 1}
      <div class="versions" role="radiogroup" aria-label={'Version : ' + entry.title}>
        {#each entry.versions as v, k (k)}
          <label class="ver"><input type="radio" name={'v-' + entry.id} checked={(vi ?? bestVersion(evs)) === k} onchange={() => setChosen(entry.id, k)} /><span>{v.label}</span><span class="nums" title={NUMS}><span class={{ gain: worthIt(evs[k], entry.wide) }}>+{fmt(evs[k].gainN)}</span>{#if evs[k].lossN}<span class="lossn">−{fmt(evs[k].lossN)}</span>{/if}</span></label>
        {/each}
      </div>
    {/if}
    {#if shown.gains.length}
      <p class="forms serif">{#each shown.gains.slice(0, 4) as x, k (k)}{#if k}{' · '}{/if}<span title={ctxText(x.w)}>{chip(x)}{x.n > 1 ? ' ×' + x.n : ''}</span>{/each}{shown.gains.length > 4 ? ' · …' : ''}</p>
    {/if}
    {#if kept.length || shown.others}
      <div class="meta">
        {#if kept.length}
          {const more = $derived(kept.length > 4)}
          {#if vi !== undefined}
            <label class="chk small"><input type="checkbox" checked={sel.exc.has(entry.id)} onchange={(e) => setExc(entry.id, (e.target as HTMLInputElement).checked)} /><span>Ne pas toucher : <span class="serif">{list(kept, open.has('l' + entry.id) ? 999 : 4)}</span></span></label>
          {:else}
            <span class="small warn">Abîmerait : <span class="serif">{list(kept, open.has('l' + entry.id) ? 999 : 4)}</span></span>
          {/if}
          {#if more}<button type="button" class="btn-link small" aria-expanded={open.has('l' + entry.id)} onclick={() => toggle('l' + entry.id)}>{open.has('l' + entry.id) ? 'moins' : '… (' + fmt(kept.length) + ')'}</button>{/if}
        {/if}
        {#if shown.others}<button type="button" class="btn-link small muted" aria-expanded={open.has('o' + entry.id)} onclick={() => toggle('o' + entry.id)} title="Formes changées sans devenir des mots du lexique">{fmt(shown.others)} non reconnue{shown.others > 1 ? 's' : ''}</button>{/if}
      </div>
      {#if open.has('o' + entry.id)}<p class="forms small-forms serif">{shown.othersEx.map((x) => chip(x) + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}{shown.others > shown.othersEx.length ? ' · …' : ''}</p>{/if}
    {/if}
  </section>
{/snippet}

<Modal title="Analyser le texte" onclose={() => (a.analyseOpen = false)}>
  {#snippet note()}
      Rien n’est appliqué au texte.{#if nExisting}{' '}Le texte est analysé tel que {nExisting > 1 ? 'vos ' + fmt(nExisting) + ' règles le laissent' : 'votre règle le laisse'}{done.size ? ', sans ' + (done.size > 1 ? 'les ' + fmt(done.size) + ' mots corrigés' : 'le mot corrigé') + ' à la main' : ''}.{/if}
  {/snippet}

  <div class="body">
    {#if a.lexiconStatus === 'erreur' || (a.lexiconStatus === 'pret' && !a.lexicon.size)}
      <p class="note bad">Aucun lexique : l’analyse en a besoin. Rechargez la page, ou chargez-en un par « Profil ou lexique… ».</p>
    {:else if !lexReady}
      <p class="note">Le lexique se charge : l’analyse commence dès qu’il est prêt.</p>
    {:else if !an}
      <p class="note">Analyse du texte…</p>
    {:else}
      {#if nothing}<p class="note">Rien de nouveau à proposer{nExisting ? ' : vos règles couvrent déjà ce que l’assistant sait repérer' : ''}.</p>{/if}
      {#each sections as s (s.id)}
        {#if s.entries.length || (s.id === 'car' && odd.length)}<div class="sec"><SectionHead title={s.title} can={s.entries.length} kept={s.entries.filter((e) => sel.chosen.has(e.id)).length} onkeep={s.entries.length ? (on) => setSection(s.entries, on) : undefined} /></div>{/if}
        {#if s.id === 'car' && odd.length}
          <div class="odd">
            <span class="note">Sans proposition, à traiter par vos propres règles :</span>
            <p class="forms">{#each odd.slice(0, 16) as c (c.c)}{const cx = $derived(ctx(c.w))}<span class="oc"><strong class="serif">{charName(c.c)}</strong> ×{fmt(c.n)} <span class="serif muted">dans « {cx.word} »</span></span>{/each}</p>
          </div>
        {/if}
        {#each s.entries as entry (entry.id)}{@render proposal(an, entry)}{/each}
      {/each}
      {#if links}<div class="sec"><SectionHead title={STEPS.find((s) => s.id === 'jonctions')!.title} can={linkKeeps.length} kept={linkKeeps.filter(Boolean).length} onkeep={setLinks} /></div>{/if}
      {#if joins && splits}
        {@render group('js', 'À lier', joins.sureN, joins.sure.map((x) => ({ w: x.w, text: joinChip(x) })), keepJoins.sure, (on) => (keepJoins.sure = on))}
        {@render group('je', 'À lier ou non selon le sens, au cas par cas', joins.eachN, joins.each.map((x) => ({ w: x.w, text: joinChip(x) })), keepJoins.each, (on) => (keepJoins.each = on))}
        {@render group('ss', 'À couper', splits.sureN, splits.sure.map((x) => ({ w: x.w, text: splitChip(x) })), keepSplits.sure, (on) => (keepSplits.sure = on))}
        {@render group('se', 'À couper ou non selon le sens, au cas par cas', splits.eachN, splits.each.map((x) => ({ w: x.w, text: splitChip(x) })), keepSplits.each, (on) => (keepSplits.each = on))}
      {/if}
      {#if present.length}<p class="note present">Déjà dans vos règles : {present.map((e) => e.title).join(', ')}.</p>{/if}
      {#if remaining.length}
        <details class="rest">
          <summary>Restera à traiter à la main · {count(remaining.length, 'forme inconnue', 'formes inconnues')} du lexique{nCapital ? ', dont ' + fmt(nCapital) + ' avec majuscule (noms propres ?)' : ''}</summary>
          <p class="forms serif">{remaining.filter((x) => !/^\p{Lu}/u.test(x.orig)).slice(0, 40).map((x) => x.from + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}</p>
        </details>
      {/if}
    {/if}
  </div>

  <footer class="foot">
    <span class="note" title={NUMS}>{an ? '+ devenues reconnues · − abîmées · ' + fmt(an.words) + ' mots, ' + count(an.unknown, 'forme inconnue', 'formes inconnues') : ''}</span>
    <div class="btns">
      <button type="button" class="btn-primary" disabled={!specs.length} onclick={create}>{specs.length > 1 ? 'Créer les ' + fmt(specs.length) + ' règles' : 'Créer la règle'}</button>
    </div>
  </footer>
</Modal>

<style>
  .body { flex: 1; min-height: 0; overflow-y: auto; padding: 16px 24px; }
  .sec { margin: 12px -24px 0; --sec-pad: 24px; }
  .sec:first-child { margin-top: -16px; }
  .sec + .entry { border-top: 0; }
  .sec + .odd { padding-top: 8px; }
  .entry { margin-left: 24px; padding: 10px 0; border-top: 1px solid var(--line-2); display: flex; flex-direction: column; gap: 3px; }
  .erow { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 16px; }
  .name { font-weight: 600; }
  .chk { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .chk.small { font-size: 13px; color: var(--ink-2); }
  .meta .chk { align-items: flex-start; }
  .meta .chk input { margin-top: 4px; }
  .rule { font-size: 13px; color: var(--muted); }
  .nums { display: inline-flex; gap: 8px; font-size: 13px; font-variant-numeric: tabular-nums; color: var(--muted); white-space: nowrap; }
  .gain { color: var(--green); }
  .lossn { color: var(--again); }
  .meta { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 0 12px; padding-left: 24px; font-size: 13px; line-height: 24px; }
  .meta .btn-link { min-height: 24px; line-height: 24px; }
  .meta .serif { font-size: 15px; }
  .small { font-size: 13px; }
  .present { margin-top: 12px; }
  .versions { display: flex; flex-direction: column; padding-left: 24px; }
  .ver { display: flex; align-items: center; gap: 8px; min-height: 24px; font-size: 13px; cursor: pointer; }
  .ver .nums { margin-left: auto; }
  .entry > .forms { padding-left: 24px; margin: 0; }
  .forms { font-size: 16px; line-height: 1.5; margin: 2px 0; overflow-wrap: anywhere; }
  .entry > .forms:not(.small-forms):not(.wrap) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .small-forms { font-size: 14px; color: var(--ink-2); }
  .odd { margin-left: 24px; padding-bottom: 12px; }
  .oc { display: inline-block; margin-right: 16px; font-size: 13px; }
  .oc strong { font-size: 18px; }
  .muted { color: var(--muted); }
  .rest { margin-top: 16px; }
  .rest summary { min-height: 28px; line-height: 28px; font-size: 13px; color: var(--ink-2); }
  .foot { flex: none; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 24px; border-top: 1px solid var(--line); }
  .btns { display: flex; gap: 8px; }
</style>
