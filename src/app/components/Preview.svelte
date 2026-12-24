<script lang="ts">
  import { atelier as a, type DeadEnd } from '../state.svelte';
  import { ALL_RULES } from '../../engine';
  import { contextParts } from '../../io';
  import { EXAMPLE_PROFILE } from '../sample';

  const nRules = $derived.by(() => {
    void a.rev;
    return a.engine?.ruleDefs.length ?? 0;
  });
  const PAGE = 150;
  let shownN = $state(PAGE);

  const pv = $derived(a.preview);
  $effect(() => {
    void pv?.label;
    shownN = PAGE;
  });

  // une ligne par changement ; ses occurrences se déplient
  type Row = { key: string; words: number[]; w2?: number; before: string; forms: string[]; each: boolean; deps: string[]; depForm: string; rank: number; dead?: DeadEnd };
  const RANKS = ['Abîment un mot connu', 'À choisir', 'Inconnus du lexique', 'Autres changements'];
  const dead = $derived.by(() => {
    void pv;
    return a.deadEnds();
  });
  const rows = $derived.by((): Row[] => {
    const p = pv;
    const e = a.engine;
    if (!p || !e) return [];
    const by = new Map<string, Row>();
    const items = p.kind === 'rule' ? p.result.items : p.words.map((w) => ({ w, w2: undefined, before: e.form(w), forms: [a.manualText(p, w)], each: false, deps: [] as string[], depForm: '' }));
    for (const it of items) {
      const key = [it.before, it.forms.join('\u0002'), it.depForm, it.w2 !== undefined].join('\u0001');
      const x = by.get(key);
      if (x) x.words.push(it.w);
      else {
        const d = dead.get(it.w);
        by.set(key, { ...it, key, words: [it.w], rank: it.each ? 1 : d ? (d.damage ? 0 : 2) : 3, dead: d });
      }
    }
    return [...by.values()].sort((x, y) => x.rank - y.rank || y.words.length - x.words.length);
  });
  let open = $state.raw(new Set<string>());
  const toggle = (k: string) => {
    const s = new Set(open);
    if (!s.delete(k)) s.add(k);
    open = s;
  };
  let wordsShown = $state(30);
  const choices = $derived(pv?.kind === 'rule' ? pv.choices : null);
  /** Variante retenue pour tous ces mots ; undefined si rien n'est choisi ou si elles diffèrent. */
  const chosen = (words: number[]) => {
    const c = choices?.get(words[0]);
    return words.every((w) => choices?.get(w) === c) ? c : undefined;
  };
  const kept = (r: Row, w: number) => !pv!.excluded.has(w) && (!r.each || !!choices?.has(w));
  /** Par rubrique, lignes non affichées comprises. `can` : mots que l'on peut retenir (une variante à choisir ne compte qu'une fois choisie). */
  const sections = $derived(
    RANKS.map((_, k) => {
      const s = { lines: 0, words: [] as number[], can: 0, kept: 0 };
      for (const r of pv ? rows : []) {
        if (r.rank !== k) continue;
        s.lines++;
        for (const w of r.words) {
          s.words.push(w);
          if (!r.each || choices?.has(w)) s.can++;
          if (kept(r, w)) s.kept++;
        }
      }
      return s;
    }),
  );

  const nSel = $derived.by(() => {
    void pv;
    return a.previewSelected();
  });

  const total = $derived(rows.reduce((n, r) => n + r.words.length, 0));
  const res = $derived(pv?.kind === 'rule' ? pv.result : null);
  const nTodo = $derived(pv?.kind === 'rule' ? pv.result.items.filter((it) => it.each && !pv.choices.has(it.w) && !pv.excluded.has(it.w)).length : 0);
  const depsAll = $derived([...new Set(rows.flatMap((r) => r.deps))]);

  // à l'ouverture d'un aperçu, le bouton Appliquer prend la main : Entrée applique
  const focusKey = $derived(pv ? (pv.kind === 'rule' ? 'r' + pv.ruleId : 'm' + pv.text) : '');
  const focusOn = (_key: string) => (el: HTMLElement) => {
    el.focus({ preventScroll: true });
  };

  // au clavier (Entrée sur le bouton), pas de double frappe juste après l'ouverture de l'aperçu
  function apply(e: MouseEvent) {
    if (e.detail === 0) a.applyFromKey(false);
    else a.applyPreview();
  }

  const nDamageKept = $derived.by(() => {
    let n = 0;
    for (const [w, d] of dead) if (d.damage && !pv?.excluded.has(w)) n++;
    return n;
  });
</script>

{#snippet context(r: Row, w: number)}
  {const c = $derived(contextParts(a.engine!, w, 6, r.w2 === undefined ? undefined : w + 1))}
  <button type="button" class="ctx" onclick={() => { a.select(w); a.scrollTo(a.doc!.wordBlock[w], w); }}><span class="muted small">{a.labels[a.doc!.wordBlock[w]]}</span> <span class="serif">…{c.left}<strong>{r.before}</strong>{c.right}…</span></button>
{/snippet}

{#snippet variants(r: Row, words: number[], ch: number | undefined)}
  <div class="vars">
    {#each r.forms as f, vi (vi)}
      <button type="button" class="vv serif" aria-pressed={(ch ?? (r.each ? -1 : 0)) === vi} onclick={() => a.choosePreview(words, vi)}>{f}</button>
    {/each}
  </div>
{/snippet}

<div class="pv" data-preview>
  {#if !pv && !nRules}
    <h2 class="h2">Premiers pas</h2>
    <ol class="steps">
      <li><strong>Écrire des règles</strong> : laissez l'atelier <button type="button" class="btn-link" onclick={() => a.openAnalyse()}>analyser le texte</button> et proposer des règles chiffrées, ou écrivez-les vous-même (bouton <em>Nouvelle règle</em> à gauche, par exemple «&nbsp;ſ&nbsp;» remplacé par «&nbsp;s&nbsp;»).</li>
      <li><strong>Vérifier l'aperçu</strong> : chaque changement proposé s'affiche ici, avec son contexte. Décochez ceux qui ne conviennent pas.</li>
      <li><strong>Appliquer</strong> : seuls les changements cochés passent dans la version modernisée. Tout reste annulable.</li>
    </ol>
    <p class="note">Un mot se corrige aussi à la main : cliquez dessus dans la colonne de droite du texte.</p>
  {:else if !pv}
    {#if a.props.list.length}<button type="button" class="btn-primary self" onclick={() => a.openPreview(ALL_RULES)}>Vérifier les changements</button>{/if}
    <p class="note">Cliquez sur une règle pour ne voir que ses changements, ou sur un mot pour le corriger.</p>
    <p class="note">Ce qui reste à moderniser : <button type="button" class="btn-link" onclick={() => a.openAnalyse()}>analyser le texte</button>.</p>
  {:else}
    <div class="label serif">{pv.label}</div>
    <div class="note">{pv.kind === 'rule' ? a.scopeName(pv.scope) : pv.unify ? 'Occurrences à unifier' : 'Autres occurrences'} · {nSel.toLocaleString('fr-FR')} retenu{nSel > 1 ? 's' : ''} sur {total.toLocaleString('fr-FR')}</div>
    {#if depsAll.length}<div class="note warn">À appliquer d'abord, le résultat en dépend : {depsAll.join(', ')}.</div>{/if}
    {#if res?.waiting}<div class="note">+ {res.waiting.toLocaleString('fr-FR')} mot(s) après les règles du dessus.</div>{/if}
    {#if res?.fixed}<div class="note">{res.fixed.toLocaleString('fr-FR')} mot(s) fixé(s) par une liste plus haut : non touchés.</div>{/if}
    {#if nTodo}<div class="note warn">{nTodo.toLocaleString('fr-FR')} mot(s) attendent le choix d'une variante.</div>{/if}
    {#if res?.skipped}<div class="note">{res.skipped} mot(s) corrigé(s) à la main : non touchés.</div>{/if}

    <div class="tools">
      <button type="button" class="btn-link" onclick={() => a.setAllPreview(true)}>Tout cocher</button>
      <button type="button" class="btn-link" onclick={() => a.setAllPreview(false)}>Tout décocher</button>
      {#if nDamageKept}<button type="button" class="btn-link" title="Sans ce changement, le mot serait reconnu au bout des règles ; avec, il ne l'est plus." onclick={() => a.excludeDamage()}>Décocher les {nDamageKept.toLocaleString('fr-FR')} qui abîment un mot</button>{/if}
    </div>
    <div class="tbl">
      {#each rows.slice(0, shownN) as r, i (r.key)}
        {const ch = $derived(chosen(r.words))}
        {const nKept = $derived(r.words.filter((w) => kept(r, w)).length)}
        {const isOpen = $derived(open.has(r.key))}
        {#if i === 0 || rows[i - 1].rank !== r.rank}
          {#if pv.kind === 'rule' && (r.rank < 3 || i > 0)}
            {const s = $derived(sections[r.rank])}
            <h3 class="sec"><label><input type="checkbox" checked={s.can > 0 && s.kept === s.can} indeterminate={s.kept > 0 && s.kept < s.can} disabled={!s.can} onchange={(e) => a.keepPreview(s.words, (e.target as HTMLInputElement).checked)} />{RANKS[r.rank]} <span class="n">{s.lines.toLocaleString('fr-FR')}</span></label></h3>
          {/if}
        {/if}
        <div class="line">
          <input type="checkbox" checked={nKept === r.words.length} indeterminate={nKept > 0 && nKept < r.words.length} disabled={r.each && !r.words.some((w) => choices?.has(w))} onchange={(e) => a.keepPreview(r.words, (e.target as HTMLInputElement).checked)} aria-label={'Garder ' + r.before + ' → ' + r.forms.join(' / ')} />
          <div class="chg">
            <button type="button" class="head serif" aria-expanded={isOpen} title={isOpen ? 'Replier' : 'Voir dans le texte'} onclick={() => { wordsShown = 30; toggle(r.key); }}>
              <span><span class="muted">{r.before}</span> → <strong>{r.forms[ch ?? 0] === undefined || (r.each && ch === undefined) ? '?' : r.forms[ch ?? 0]}</strong></span><span class="n">{r.words.length > 1 ? '×' + r.words.length.toLocaleString('fr-FR') : ''}</span>
            </button>
            {#if r.forms.length > 1}{@render variants(r, r.words, ch)}{/if}
            {#if r.deps.length}<div class="small warn">après {r.deps.join(', ')} : {r.depForm}</div>{/if}
            {#if r.dead && !r.forms.includes(r.dead.end)}<div class="small muted">au bout : <span class="serif">{r.dead.end}</span></div>{/if}
            {#if isOpen}
              {#each r.words.slice(0, wordsShown) as w (w)}
                <div class="occ">
                  {#if r.words.length > 1 && !r.each}<input type="checkbox" checked={kept(r, w)} onchange={() => a.keepPreview([w], !kept(r, w))} aria-label="Garder cette occurrence" />{/if}
                  <div>{@render context(r, w)}{#if r.each && r.words.length > 1}{@render variants(r, [w], choices?.get(w))}{/if}</div>
                </div>
              {/each}
              {#if r.words.length > wordsShown}<button type="button" class="btn-link" onclick={() => (wordsShown += PAGE)}>Afficher la suite ({(r.words.length - wordsShown).toLocaleString('fr-FR')})</button>{/if}
            {:else if r.rank < 3}{@render context(r, r.words[0])}{/if}
          </div>
        </div>
      {/each}
      {#if rows.length > shownN}
        <button type="button" class="btn-link more" onclick={() => (shownN += PAGE)}>Afficher la suite ({(rows.length - shownN).toLocaleString('fr-FR')} non affichés, retenus sauf décochage)</button>
      {/if}
    </div>
    <div class="act">
      <button type="button" class="btn-primary" disabled={!nSel} onclick={apply} onkeydown={(e) => e.key === 'Enter' && e.repeat && e.preventDefault()} {@attach focusOn(focusKey)}>Appliquer ({nSel.toLocaleString('fr-FR')})</button>
      <button type="button" class="btn" onclick={() => a.discardPreview()}>Fermer</button>
    </div>
  {/if}
</div>

<style>
  .steps { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 10px; font-size: 13px; line-height: 1.5; color: var(--ink-2); }
  .steps strong { color: var(--ink); font-weight: 600; }
  .pv { display: flex; flex-direction: column; gap: 6px; min-height: 0; }
  .label { font-size: 18px; }
  .tools { display: flex; flex-wrap: wrap; gap: 4px 12px; }
  .tbl { border-top: 1px solid var(--line); margin: 0 -16px; overflow-x: auto; }
  .sec { margin: 0; background: var(--seg); border-bottom: 1px solid var(--line); font-size: 13px; font-weight: 600; color: var(--ink); }
  .sec label { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 0 16px; cursor: pointer; }
  .sec input { flex: none; margin: 0; accent-color: var(--blue); }
  .n { font-family: var(--sans); font-size: 12px; font-weight: 400; color: var(--muted); }
  .line { display: flex; gap: 10px; padding: 4px 16px; border-bottom: 1px solid var(--line-2); }
  .line input { flex: none; align-self: flex-start; margin: 7px 0 0; accent-color: var(--blue); }
  .chg { flex: 1; min-width: 0; }
  .head { display: flex; width: 100%; justify-content: space-between; align-items: baseline; gap: 8px; min-height: 26px; padding: 0; border: 0; background: transparent; text-align: left; font-size: 16px; overflow-wrap: anywhere; }
  .occ { display: flex; gap: 8px; padding: 2px 0; }
  .occ input { margin-top: 5px; }
  .self { align-self: flex-start; }
  .ctx { display: block; margin-top: 3px; border: 0; background: transparent; padding: 0; text-align: left; font-size: 14px; line-height: 1.4; }
  .ctx:hover .serif { text-decoration: underline; }
  .muted { color: var(--muted); }
  .small { font-size: 11px; }
  .vars { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 4px; }
  .vv { min-height: 26px; padding: 0 7px; border: 1px solid var(--field); border-radius: 6px; background: #fff; font-size: 15px; }
  .vv[aria-pressed='true'] { background: var(--blue); border-color: var(--blue); color: #fff; }
  .more { margin: 8px 16px; text-align: left; }
  .act { display: flex; gap: 8px; padding-top: 10px; position: sticky; bottom: 0; background: #fff; padding-bottom: 4px; }
</style>
