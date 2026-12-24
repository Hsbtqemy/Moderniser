<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import { incoherences } from '../../engine';
  import { contextParts } from '../../io';

  // formes anciennes modernisées de plusieurs façons, ou autrement que dans la table
  const bad = $derived.by(() => {
    void a.rev;
    return incoherences(a.textForms(), a.forms);
  });
  const PAGE = 30;
  let shown = $state(PAGE);
  const fmt = (n: number) => n.toLocaleString('fr-FR');

  function see(w: number) {
    a.select(w);
    a.scrollTo(a.doc!.wordBlock[w], w);
  }
</script>

{#if bad.length}
  <details class="coh">
    <summary>{fmt(bad.length)} forme{bad.length > 1 ? 's' : ''} modernisée{bad.length > 1 ? 's' : ''} de plusieurs façons</summary>
    {#each bad.slice(0, shown) as b (b.old)}
      {const words = $derived(b.variants.flatMap((v) => v.words))}
      <section class="entry" aria-label={b.old}>
        <div class="er">
          <span class="serif old">{b.old}{#if b.table.length}{' '}<span class="muted small">· table : {b.table.join(' / ')}</span>{/if}</span>
          <button type="button" class="btn-link" title="Ajoute ces formes à la table : elles ne seront plus signalées" onclick={() => a.establish([{ old: b.old, forms: b.variants.map((v) => v.form) }])}>{b.variants.length > 1 ? 'Tout admettre' : 'Admettre'}</button>
        </div>
        {#each b.variants as v (v.form)}
          {const c = $derived(contextParts(a.engine!, v.words[0], 6))}
          <div class="er">
            <span class="serif form">{v.form} <span class="muted small">×{fmt(v.words.length)}</span></span>
            {#if b.variants.length > 1}<button type="button" class="btn" title="Voir l'aperçu : tout ramener à cette forme" onclick={() => a.previewUnify(b.old, v.form, words)}>Unifier…</button>{/if}
          </div>
          <button type="button" class="ctx serif" title="Voir dans le texte" onclick={() => see(v.words[0])}>…{c.left}<strong>{c.word}</strong>{c.right}…</button>
        {/each}
        {#each b.table.filter((f) => !b.variants.some((v) => v.form === f)) as f (f)}
          <div class="er">
            <span class="serif form">{f} <span class="muted small">forme de la table</span></span>
            <button type="button" class="btn" title="Voir l'aperçu : tout ramener à cette forme" onclick={() => a.previewUnify(b.old, f, words)}>Unifier…</button>
          </div>
        {/each}
      </section>
    {/each}
    {#if bad.length > shown}<button type="button" class="btn-link" onclick={() => (shown += PAGE)}>Afficher la suite ({fmt(bad.length - shown)})</button>{/if}
  </details>
{/if}

<style>
  .coh { padding: 8px 0; border-bottom: 1px solid var(--line-2); }
  summary { cursor: pointer; font-size: 13px; font-weight: 500; color: var(--again); }
  .entry { padding: 8px 0; border-top: 1px solid var(--line-2); }
  summary + .entry { border-top: 0; }
  .er { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .old { font-size: 17px; }
  .form { font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
  .ctx { display: block; width: 100%; border: 0; background: transparent; padding: 0; text-align: left; font-size: 14px; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ctx:hover { text-decoration: underline; }
  .muted { color: var(--muted); font-weight: 400; }
  .small { font-size: 12px; font-family: var(--sans); }
</style>
