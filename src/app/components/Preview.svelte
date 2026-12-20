<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import { contextOf } from '../../io';

  const PAGE = 150;
  let shownN = $state(PAGE);

  const pv = $derived(a.preview);
  $effect(() => {
    void pv?.label;
    shownN = PAGE;
  });

  type Row = { w: number; before: string; forms: string[]; each: boolean; deps: string[]; depForm: string };
  const rows = $derived.by((): Row[] => {
    const p = pv;
    const e = a.engine;
    if (!p || !e) return [];
    if (p.kind === 'rule') return p.result.items;
    return p.words.map((w) => ({ w, before: e.form(w), forms: [p.text], each: false, deps: [], depForm: '' }));
  });

  const ctx = (w: number) => {
    const c = contextOf(a.engine!, w, 6);
    const i = c.indexOf('[');
    const j = c.lastIndexOf(']');
    return { left: c.slice(0, i), right: c.slice(j + 1) };
  };

  const nSel = $derived.by(() => {
    void pv;
    return a.previewSelected();
  });

  const res = $derived(pv?.kind === 'rule' ? pv.result : null);
  const nTodo = $derived(pv?.kind === 'rule' ? pv.result.items.filter((it) => it.each && !pv.choices.has(it.w) && !pv.excluded.has(it.w)).length : 0);
  const depsAll = $derived.by(() => {
    const s = new Set<string>();
    for (const r of rows) for (const d of r.deps) s.add(d);
    return [...s];
  });
  const chosen = (w: number) => (pv?.kind === 'rule' ? pv.choices.get(w) : undefined);
</script>

<div class="pv">
  {#if !pv}
    <p class="note">Choisissez une portée puis une règle : ses changements s'affichent ici, à cocher avant d'être appliqués. Cliquez sur un mot du texte modernisé pour ouvrir sa fiche.</p>
  {:else}
    <div class="label serif">{pv.label}</div>
    <div class="note">{pv.kind === 'rule' ? a.scopeName(pv.scope) : 'Autres occurrences'} · {nSel.toLocaleString('fr-FR')} changement(s) retenu(s) sur {rows.length.toLocaleString('fr-FR')}</div>
    {#if depsAll.length}<div class="note warn">Des règles placées plus haut, pas encore appliquées ici, changeraient le résultat : {depsAll.join(', ')}. Mieux vaut les appliquer d'abord.</div>{/if}
    {#if res?.waiting}<div class="note">{res.waiting.toLocaleString('fr-FR')} autre(s) mot(s) seront concernés une fois appliquées les règles placées plus haut.</div>{/if}
    {#if res?.fixed}<div class="note">{res.fixed.toLocaleString('fr-FR')} mot(s) fixé(s) par une liste de formes définitives placée plus haut : non touchés.</div>{/if}
    {#if nTodo}<div class="note warn">{nTodo.toLocaleString('fr-FR')} mot(s) attendent le choix d'une variante : ils ne seront appliqués qu'une fois choisie.</div>{/if}
    {#if res?.skipped}<div class="note">{res.skipped} passage(s) corrigé(s) à la main : ignoré(s), la main l'emporte.</div>{/if}

    <div class="tools">
      <button type="button" class="btn-link" onclick={() => a.setAllPreview(true)}>Tout cocher</button>
      <button type="button" class="btn-link" onclick={() => a.setAllPreview(false)}>Tout décocher</button>
    </div>
    <div class="tbl">
      <table class="t">
        <thead><tr><th scope="col">Garder</th><th scope="col">Changement et contexte</th></tr></thead>
        <tbody>
          {#each rows.slice(0, shownN) as it (it.w)}
            {const c = $derived(ctx(it.w))}
            {const ch = $derived(chosen(it.w))}
            {const needs = $derived(it.each && ch === undefined)}
            <tr>
              <td>
                <input type="checkbox" checked={!pv.excluded.has(it.w) && !needs} disabled={needs} onchange={() => a.togglePreviewItem(it.w)} aria-label={'Garder ' + it.before + ' → ' + it.forms.join(' / ')} />
              </td>
              <td class="chg">
                <div class="serif"><span class="muted">{it.before}</span> → <strong>{it.each ? (ch !== undefined ? it.forms[ch] : '?') : it.forms[0]}</strong></div>
                {#if it.forms.length > 1}
                  <div class="vars">
                    {#each it.forms as f, vi (vi)}
                      <button type="button" class="vv serif" aria-pressed={(ch ?? (it.each ? -1 : 0)) === vi} onclick={() => a.choosePreview(it.w, vi)}>{f}</button>
                    {/each}
                  </div>
                {/if}
                {#if it.deps.length}<div class="small warn">après {it.deps.join(', ')} : {it.depForm}</div>{/if}
                <button type="button" class="ctx" onclick={() => { a.select(it.w); a.scrollTo(a.doc!.wordBlock[it.w], it.w); }}><span class="muted small">{a.labels[a.doc!.wordBlock[it.w]]}</span> <span class="serif">…{c.left}<strong>{it.before}</strong>{c.right}…</span></button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if rows.length > shownN}
        <button type="button" class="btn-link more" onclick={() => (shownN += PAGE)}>Afficher {Math.min(PAGE, rows.length - shownN)} de plus ({(rows.length - shownN).toLocaleString('fr-FR')} non affichés, retenus sauf décochage)</button>
      {/if}
    </div>
    <div class="act">
      <button type="button" class="btn-primary" disabled={!nSel} onclick={() => a.applyPreview()}>Appliquer {nSel.toLocaleString('fr-FR')} changement(s)</button>
      <button type="button" class="btn" onclick={() => a.discardPreview()}>Abandonner</button>
    </div>
  {/if}
</div>

<style>
  .pv { display: flex; flex-direction: column; gap: 6px; min-height: 0; }
  .label { font-size: 18px; }
  .tools { display: flex; gap: 12px; }
  .tbl { border-top: 1px solid var(--line); margin: 0 -16px; overflow-x: auto; }
  .t th:first-child, .t td:first-child { padding-left: 16px; width: 1%; }
  .chg > .serif { font-size: 16px; white-space: nowrap; }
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
