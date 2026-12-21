<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import { analyse, bestVersion, CATALOG, newCache, rulesFor, STEPS, worthIt, autoLabel, type Analysis, type CatalogEntry, type Eval, type Selection, type Step } from '../../engine';
  import { contextOf } from '../../io';
  import Icon from './Icon.svelte';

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
  const run = (s: Selection): Analysis => analyse(a.engine!.doc, a.lexicon, existing(), s, CATALOG, cache);

  // réponses par défaut, entrée par entrée : chacune est mesurée après les précédentes
  function defaults() {
    const s: Selection = { chosen: new Map(), exc: new Map() };
    for (const entry of CATALOG) {
      const an = run(s);
      if (an.present.has(entry.id)) continue;
      const evs = an.evals.get(entry.id)!;
      const vi = bestVersion(evs);
      if (!worthIt(evs[vi])) continue;
      s.chosen.set(entry.id, vi);
      if (evs[vi].losses.length) s.exc.set(entry.id, new Set(evs[vi].losses.map((x) => x.from.toLowerCase())));
    }
    sel = s;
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

  const visible = (step: Step): CatalogEntry[] => (an ? CATALOG.filter((e) => e.step === step && (an.present.has(e.id) || an.evals.get(e.id)!.some((ev) => ev.touched > 0))) : []);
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

  const specs = $derived(an ? rulesFor(an, sel) : []);
  const nCapital = $derived(an ? an.remaining.filter((x) => /^\p{Lu}/u.test(x.orig)).length : 0);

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
  const charName = (c: string) => (/\p{M}/u.test(c) ? '◌' + c : c);
  const summary = (ev: Eval) => (ev.gainN ? fmt(ev.gainN) + ' occurrences reconnues' : 'aucune forme reconnue') + (ev.lossN ? ' · ' + fmt(ev.losses.length) + ' forme(s) déjà correcte(s) touchée(s)' : '');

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

<dialog class="dlg" aria-labelledby="analyse-titre" {@attach modal}>
  <header class="head">
    <div>
      <h2 id="analyse-titre" class="title">Analyser le texte</h2>
      <p class="note">L'atelier confronte les formes du texte au lexique moderne et propose des règles, chiffres à l'appui. Vous choisissez ; rien n'est appliqué au texte.</p>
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
      <p class="note bad">Aucun lexique n'est disponible : l'analyse en a besoin pour savoir quels mots sont déjà modernes. Rechargez la page, ou chargez un lexique depuis l'onglet Profils.</p>
    {:else if !lexReady}
      <p class="note">Le lexique se charge : l'analyse commence dès qu'il est prêt.</p>
    {:else if !an}
      <p class="note">Analyse du texte…</p>
    {:else if view === 'fin'}
      <p class="lead">{specs.length ? fmt(specs.length) + (specs.length > 1 ? ' règles seront créées' : ' règle sera créée') + ', dans cet ordre :' : 'Aucune règle retenue.'}</p>
      {#if specs.length}
        <ol class="recap">
          {#each specs as r, i (i)}
            <li><span class="serif">{autoLabel({ ...r, id: '' })}</span>{#if r.exc?.length}<span class="note">{' · ' + r.exc.length + ' exception(s)'}</span>{/if}{#if r.choice === 'each'}<span class="note">{' · au cas par cas'}</span>{/if}</li>
          {/each}
        </ol>
        <p class="note">Elles s'ajoutent aux règles de ce texte, avant la règle d'accents. Chacune garde ses exemples tirés du texte, vérifiés à chaque modification. Ensuite, un clic sur une règle ouvre son aperçu : c'est là que vous validez, mot par mot si besoin.</p>
      {/if}
      <h3 class="kicker">Ce qui restera à traiter à la main</h3>
      <p class="note">{fmt(an.remaining.length)} forme(s) toujours inconnues du lexique après ces règles{nCapital ? ', dont ' + fmt(nCapital) + ' avec une majuscule (sans doute des noms propres)' : ''} : mots disparus, latin, graphies rares. Les plus fréquentes, telles que les règles les laisseront :</p>
      <p class="forms serif">{an.remaining.filter((x) => !/^\p{Lu}/u.test(x.orig)).slice(0, 40).map((x) => x.from + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}</p>
    {:else}
      <p class="lead">{STEPS.find((s) => s.id === view)?.intro}</p>
      {#if view === 'car'}
        {const odd = $derived(an.chars.filter((c) => !c.handled))}
        {#if odd.length}
          <div class="odd">
            <span class="kicker">Autres caractères, sans proposition</span>
            <p class="note">À traiter par une règle écrite vous-même (bouton Nouvelle règle), si besoin.</p>
            <p class="forms">{#each odd.slice(0, 16) as c (c.c)}{const cx = $derived(ctx(c.w))}<span class="oc"><strong class="serif">{charName(c.c)}</strong> ×{fmt(c.n)} <span class="serif muted">dans « {cx.word} »</span></span>{/each}</p>
          </div>
        {/if}
      {/if}
      {#if !entries.length}
        <p class="note">Rien à proposer à cette étape pour ce texte.</p>
      {/if}
      {#each entries as entry (entry.id)}
        {const evs = $derived(an.evals.get(entry.id)!)}
        {const vi = $derived(sel.chosen.get(entry.id))}
        {const shown = $derived(evs[vi ?? bestVersion(evs)])}
        <section class="entry">
          {#if an.present.has(entry.id)}
            <div class="row"><span class="name">{entry.title}</span><span class="note">déjà dans vos règles</span></div>
          {:else}
            <div class="row">
              <label class="chk"><input type="checkbox" checked={vi !== undefined} onchange={(e) => setChosen(entry.id, (e.target as HTMLInputElement).checked ? bestVersion(evs) : undefined)} /><span class="name">{entry.title}</span></label>
              <span class={['note', { good: worthIt(shown) }]}>{summary(shown)}</span>
            </div>
            {#if entry.versions.length > 1}
              <div class="versions" role="radiogroup" aria-label={'Version : ' + entry.title}>
                {#each entry.versions as v, k (k)}
                  <label class="ver"><input type="radio" name={'v-' + entry.id} checked={(vi ?? bestVersion(evs)) === k} onchange={() => setChosen(entry.id, k)} /><span>{v.label}</span><span class="note">+{fmt(evs[k].gainN)} / −{fmt(evs[k].lossN)}</span></label>
                {/each}
              </div>
            {:else}
              <div class="note">{entry.versions[0].label}</div>
            {/if}
            {#if entry.note}<p class="note">{entry.note}</p>{/if}
            {#if shown.gains.length}
              <p class="forms serif">{shown.gains.slice(0, 6).map((x) => chip(x) + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}{shown.gains.length > 6 ? ' · …' : ''}</p>
              {const cx = $derived(ctx(shown.gains[0].w))}
              <p class="ctx serif">… {cx.left}<mark>{cx.word}</mark>{cx.right} …</p>
            {/if}
            {#if shown.others}<p class="note">{fmt(shown.others)} autre(s) forme(s) changent sans devenir reconnues — parfois rattrapées par une règle suivante, parfois abîmées : <span class="serif">{shown.othersEx.slice(0, 6).map((x) => chip(x) + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}{shown.others > 6 ? ' · …' : ''}</span></p>{/if}
            {#if shown.losses.length}
              <div class="loss">
                <p class="note warn">Toucherait {fmt(shown.losses.length)} forme(s) déjà correcte(s) ({fmt(shown.lossN)} occurrences) : <span class="serif">{shown.losses.slice(0, 10).map((x) => x.from + (x.n > 1 ? ' ×' + x.n : '')).join(' · ')}{shown.losses.length > 10 ? ' · …' : ''}</span></p>
                {#if vi !== undefined}
                  <label class="chk small"><input type="checkbox" checked={sel.exc.has(entry.id)} onchange={(e) => setExc(entry.id, (e.target as HTMLInputElement).checked)} /><span>Les mettre en exceptions : la règle n'y touchera pas</span></label>
                {/if}
              </div>
            {/if}
          {/if}
        </section>
      {/each}
    {/if}
  </div>

  <footer class="foot">
    <span class="note">{an ? fmt(an.words) + ' mots · ' + fmt(an.forms) + ' formes · ' + fmt(an.unknown) + ' inconnues du lexique au départ' : ''}</span>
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
  .entry { padding: 12px 0; border-top: 1px solid var(--line-2); display: flex; flex-direction: column; gap: 4px; }
  .row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 16px; }
  .name { font-weight: 600; }
  .chk { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .chk input, .ver input { width: 16px; height: 16px; margin: 0; accent-color: var(--blue); }
  .chk.small { font-size: 13px; color: var(--ink-2); }
  .good { color: var(--green); }
  .versions { display: flex; flex-direction: column; gap: 2px; padding-left: 24px; }
  .ver { display: flex; align-items: center; gap: 8px; font-size: 13px; cursor: pointer; }
  .entry > .note, .entry > .forms, .entry > .ctx, .loss { padding-left: 24px; margin: 0; }
  .forms { font-size: 16px; line-height: 1.5; margin: 2px 0; overflow-wrap: anywhere; }
  .ctx { font-size: 15px; color: var(--ink-2); }
  .ctx mark { background: var(--pend-bg); border-bottom: 2px dashed var(--pend); color: inherit; }
  .loss { display: flex; flex-direction: column; gap: 4px; }
  .loss .note { margin: 0; }
  .odd { padding-bottom: 12px; }
  .odd .note { margin: 2px 0; }
  .oc { display: inline-block; margin-right: 16px; font-size: 13px; }
  .oc strong { font-size: 18px; }
  .muted { color: var(--muted); }
  .recap { margin: 0 0 12px; padding-left: 22px; display: flex; flex-direction: column; gap: 4px; }
  .recap .serif { font-size: 16px; }
  .foot { flex: none; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 24px; border-top: 1px solid var(--line); }
  .btns { display: flex; gap: 8px; }
</style>
