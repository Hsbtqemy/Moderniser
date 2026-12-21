<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { atelier as a } from '../state.svelte';
  import Block from './Block.svelte';
  import Icon from './Icon.svelte';
  import HoverCard from './HoverCard.svelte';

  // ------------------------------------------------------------ liste virtuelle
  // Seuls les blocs visibles (et quelques-uns autour) sont dans la page : un
  // texte de plusieurs centaines de pages reste fluide.

  let scroller: HTMLDivElement | undefined = $state();
  let scrollTop = $state(0);
  let viewH = $state(800);
  let width = $state(1000);
  const heights = new Map<number, number>();
  let hv = $state(0); // augmente quand des hauteurs mesurées changent

  const items = $derived(a.shown);

  function estimate(b: number): number {
    const blk = a.doc!.blocks[b];
    const colChars = Math.max(20, (width / 2 - 130) / 8.6);
    const lines = Math.max(1, Math.ceil(blk.text.length / colChars));
    const lh = blk.role === 'note' ? 23 : blk.role === 'head' ? 34 : 31;
    return lines * lh + (blk.role === 'note' ? 18 : 38);
  }

  const offsets = $derived.by(() => {
    void hv;
    const n = items.length;
    const off = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) off[i + 1] = off[i] + (heights.get(items[i]) ?? estimate(items[i]));
    return off;
  });

  function indexAt(y: number): number {
    const off = offsets;
    let lo = 0;
    let hi = items.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (off[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return Math.max(0, lo);
  }

  const OVER = 4;
  const range = $derived.by(() => {
    if (!items.length) return { start: 0, end: 0 };
    const start = Math.max(0, indexAt(scrollTop) - OVER);
    const end = Math.min(items.length, indexAt(scrollTop + viewH) + 1 + OVER);
    return { start, end };
  });
  const visible = $derived(items.slice(range.start, range.end));

  let pendingMeasure: Array<[number, number, number]> = [];
  let raf = 0;
  function flushMeasure() {
    raf = 0;
    if (!scroller) return;
    const first = indexAt(scroller.scrollTop);
    let delta = 0;
    let changed = false;
    for (const [b, h, idx] of pendingMeasure) {
      const old = heights.get(b) ?? estimate(b);
      if (Math.abs(old - h) < 0.5) continue;
      heights.set(b, h);
      changed = true;
      if (idx < first) delta += h - old;
    }
    pendingMeasure = [];
    if (changed) {
      hv++;
      if (delta) scroller.scrollTop += delta;
    }
  }

  const measure = (b: number) => (node: HTMLElement) => {
    const ro = new ResizeObserver((entries) => {
      for (const en of entries) {
        const h = (en.target as HTMLElement).offsetHeight;
        pendingMeasure.push([b, h, items.indexOf(b)]);
      }
      if (!raf) raf = requestAnimationFrame(flushMeasure);
    });
    ro.observe(node);
    return () => ro.disconnect();
  };

  // demande de défilement (plan, navigation, recherche)
  $effect(() => {
    // seule la demande compte : les hauteurs mesurées ensuite ne doivent pas ramener le texte en arrière
    const req = a.scrollReq;
    if (!req || !scroller) return;
    const el0 = scroller;
    const idx = untrack(() => items.indexOf(req.b));
    if (idx < 0) return;
    el0.scrollTop = Math.max(0, untrack(() => offsets[idx]) - 60);
    scrollTop = el0.scrollTop;
    void tick().then(() =>
      requestAnimationFrame(() => {
        const el = req.w !== undefined ? document.getElementById('w-' + req.w) : document.getElementById('blk-' + req.b);
        if (el) {
          el.scrollIntoView({ block: req.w !== undefined ? 'center' : 'start' });
          if (req.w !== undefined) (el as HTMLElement).focus({ preventScroll: true });
        }
      }),
    );
  });

  // largeur des colonnes : les hauteurs estimées et mesurées changent
  let lastW = 0;
  $effect(() => {
    if (Math.abs(width - lastW) > 40) {
      lastW = width;
      heights.clear();
      hv++;
    }
  });

  function onScroll() {
    if (!scroller) return;
    scrollTop = scroller.scrollTop;
    a.hov = null;
    // bloc courant : le premier visible
    const i = indexAt(scrollTop + 40);
    if (items[i] !== undefined && a.sel === null && !a.edit && a.preview === null) a.cur = items[i];
  }

  // ------------------------------------------------------------ barre de navigation

  const nProp = $derived(a.props.list.length);
  const propPos = $derived(a.posIn(a.props.list));
  const matchPos = $derived(a.posIn(a.matches));
  const nDone = $derived([...a.review.values()].filter((x) => x === 'done').length);
  const nAgain = $derived([...a.review.values()].filter((x) => x === 'again').length);
  let legend = $state(false);
  let qDraft = $state(a.q);
  // recherche lancée d'ailleurs (fiche du mot)
  $effect(() => {
    const q = a.q;
    untrack(() => {
      if (q !== qDraft) qDraft = q;
    });
  });
  let qTimer: ReturnType<typeof setTimeout> | null = null;
  function onQ(e: Event) {
    qDraft = (e.target as HTMLInputElement).value;
    if (qTimer) clearTimeout(qTimer);
    qTimer = setTimeout(() => (a.q = qDraft), 250);
  }
  function onQKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      a.q = qDraft;
      a.jump('match', e.shiftKey ? -1 : 1);
    }
  }
</script>

<main class="main" bind:clientWidth={width}>
  <div class="bar">
    <div class="stats">
      <button type="button" class="btn-ghost icon-btn" aria-pressed={a.leftOpen} aria-label="Volet des règles" title={a.leftOpen ? 'Replier le volet des règles' : 'Déplier le volet des règles'} onclick={() => (a.leftOpen = !a.leftOpen)}><Icon name="left" /></button>
      {#if a.stats.modified}<span><strong>{a.stats.modified.toLocaleString('fr-FR')}</strong> mots modernisés</span>{/if}
      {#if a.stats.manual}<span><strong>{a.stats.manual.toLocaleString('fr-FR')}</strong> corrections manuelles</span>{/if}
      {#if !a.stats.modified && !a.stats.manual}<span>Aucun mot modernisé pour l'instant</span>{/if}
    </div>
    <div class="stats">
      {#if nProp}<label class="chk"><input type="checkbox" bind:checked={a.showProps} />Signaler les propositions</label>{/if}
      <button type="button" class="btn-ghost icon-btn" aria-pressed={legend} aria-label="Légende et raccourcis clavier" title="Légende et raccourcis clavier" onclick={() => (legend = !legend)}><Icon name="help" /></button>
      <button type="button" class="btn-ghost icon-btn" aria-pressed={a.rightOpen} aria-label="Volet de travail" title={a.rightOpen ? 'Replier le volet de travail' : 'Déplier le volet de travail'} onclick={() => (a.rightOpen = !a.rightOpen)}><Icon name="right" /></button>
    </div>
  </div>
  <div role="toolbar" aria-label="Navigation dans le texte" class="bar nav">
    <div class="grp">
      <label for="atelier-q" class="sr-only">Rechercher dans le texte</label>
      <input id="atelier-q" class="field q" type="search" value={qDraft} oninput={onQ} onkeydown={onQKey} placeholder="Rechercher  ( / )" />
      {#if a.q.trim().length >= 2}
        <button type="button" class="btn-ghost icon-btn" disabled={!a.matches.length} aria-label="Résultat précédent" onclick={() => a.jump('match', -1)}><Icon name="up" /></button>
        <button type="button" class="btn-ghost icon-btn" disabled={!a.matches.length} aria-label="Résultat suivant" onclick={() => a.jump('match', 1)}><Icon name="down" /></button>
      {/if}
      <span class="info" aria-live="polite">{a.q.trim().length >= 2 ? (a.matches.length ? (matchPos >= 0 ? matchPos + 1 + ' / ' : '') + a.matches.length.toLocaleString('fr-FR') : 'aucun résultat') : ''}</span>
    </div>
    {#if nProp}
      <div class="grp">
        <span>Propositions</span>
        <button type="button" class="btn-ghost icon-btn" aria-label="Proposition précédente (K)" title="Proposition précédente (K)" onclick={() => a.jump('prop', -1)}><Icon name="up" /></button>
        <span class="info pos">{(propPos >= 0 ? propPos + 1 : '–') + ' / ' + nProp.toLocaleString('fr-FR')}</span>
        <button type="button" class="btn-ghost icon-btn" aria-label="Proposition suivante (J)" title="Proposition suivante (J)" onclick={() => a.jump('prop', 1)}><Icon name="down" /></button>
      </div>
    {/if}
    {#if nDone || nAgain || a.onlyTodo}
      <div class="grp end">
        <span><strong>{nDone.toLocaleString('fr-FR')} / {(a.doc?.blocks.length ?? 0).toLocaleString('fr-FR')}</strong> blocs relus</span>
        {#if nAgain}<span class="warn">{nAgain} à revoir</span>{/if}
        <label class="chk"><input type="checkbox" bind:checked={a.onlyTodo} />Non relus seulement</label>
      </div>
    {/if}
  </div>
  <div class="cols-head">
    <div><Icon name="lock" size={13} />Original · verrouillé</div>
    <div><Icon name="pen" size={13} />Version modernisée · modifiable</div>
  </div>

  <div class="scroll" bind:this={scroller} bind:clientHeight={viewH} onscroll={onScroll}>
    {#if a.onlyTodo && !items.length}
      <p class="done">Tous les blocs sont relus. Décochez « Non relus seulement » pour revoir le texte entier.</p>
    {/if}
    <div style={'height:' + offsets[range.start] + 'px'}></div>
    {#each visible as b (b)}
      <div {@attach measure(b)}><Block {b} /></div>
    {/each}
    <div style={'height:' + (offsets[items.length] - offsets[range.end]) + 'px'}></div>
  </div>

  {#if legend}
  <div class="legend">
    <span><i class="sw rule"></i>règle appliquée</span>
    <span><i class="sw manual"></i>correction manuelle</span>
    <span><i class="sw prop"></i>proposition disponible</span>
    <span><i class="sw pend"></i>en aperçu</span>
    <span><i class="sw orig"></i>forme touchée dans l'original</span>
    <span class="keys">Clavier : <kbd>J</kbd> / <kbd>K</kbd> proposition suivante / précédente · <kbd>A</kbd> appliquer ici · <kbd>1</kbd>–<kbd>9</kbd> choisir une variante · <kbd>R</kbd> bloc relu · <kbd>/</kbd> rechercher · <kbd>N</kbd> nouvelle règle · <kbd>Entrée</kbd> créer la règle, appliquer l'aperçu</span>
    <span class="keys">Un bloc se marque relu avec le bouton « Relu ? » à côté de son numéro (visible au survol) ou la touche <kbd>R</kbd>.</span>
  </div>
  {/if}

  <HoverCard />
</main>

<style>
  .main { flex: 1 1 440px; min-width: 0; display: flex; flex-direction: column; background: #fff; }
  .bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 16px; padding: 6px 12px; border-bottom: 1px solid var(--line); font-size: 13px; color: var(--muted); }
  .bar strong { font-weight: 600; color: var(--ink); }
  .stats { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 18px; }
  .nav { color: var(--ink-2); justify-content: flex-start; gap: 6px 20px; }
  .grp { display: flex; align-items: center; gap: 4px; }
  .grp.end { margin-left: auto; gap: 4px 12px; flex-wrap: wrap; }
  .q { width: 180px; min-height: 32px; font-size: 13px; }
  .info { font-size: 12px; color: var(--muted); }
  .pos { min-width: 56px; text-align: center; }
  .chk { display: flex; align-items: center; gap: 8px; min-height: 32px; color: var(--ink); cursor: pointer; }
  .chk input { width: 16px; height: 16px; margin: 0; accent-color: var(--blue); }
  .cols-head { flex: none; display: grid; grid-template-columns: 1fr 1fr; font-size: 12px; font-weight: 600; color: var(--muted); border-bottom: 1px solid var(--line); }
  .cols-head > div { display: flex; align-items: center; gap: 6px; padding: 8px 24px; }
  .cols-head > div:first-child { background: var(--paper-2); }
  .cols-head > div:last-child { border-left: 1px solid var(--line); }
  .scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; }
  .scroll > div:not(:first-child):not(:last-child) { border-bottom: 1px solid var(--line-2); }
  .done { margin: 0; padding: 32px 24px; font-size: 14px; color: var(--muted); }
  .legend { flex: none; display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 8px 16px; border-top: 1px solid var(--line); font-size: 12px; color: var(--muted); }
  .legend span { display: flex; align-items: center; gap: 6px; }
  .sw { display: inline-block; width: 18px; height: 10px; border-radius: 2px; }
  .sw.rule { background: var(--blue-bg); border-bottom: 2px solid var(--blue); }
  .sw.manual { background: var(--violet-bg); border-bottom: 2px solid var(--violet); }
  .sw.prop { border-bottom: 2px dotted var(--amber); }
  .sw.pend { background: var(--pend-bg); border-bottom: 2px dashed var(--pend); }
  .sw.orig { border-bottom: 1px dotted #5b616b; }
  .legend .keys { display: block; flex-basis: 100%; }
</style>
