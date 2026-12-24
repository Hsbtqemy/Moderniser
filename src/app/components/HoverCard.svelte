<script lang="ts">
  import { count } from '../format';
  import { atelier as a } from '../state.svelte';

  const card = $derived.by(() => {
    void a.rev;
    const h = a.hov;
    const e = a.engine;
    if (!h || !e || h.w === a.sel) return null;
    const chain = e.chain(h.w);
    const props = e.propositions(h.w);
    return {
      x: Math.min(h.x, window.innerWidth - 290),
      y: h.y + 6,
      cur: e.shown(h.w),
      orig: e.junction(h.w) ? e.span(e.junction(h.w)!.left, e.junction(h.w)!.right) : e.orig(h.w),
      chain: chain.length ? chain.map((c) => c.label).join(' · ') : 'Forme d’origine',
      props: props.length ? count(props.length, 'proposition') + ' : ' + props.map((p) => p.forms.join(' / ')).join(' ; ') : '',
    };
  });
</script>

{#if card}
  <div class="hc" style={'left:' + card.x + 'px; top:' + card.y + 'px'} role="tooltip">
    <div class="cur serif">{card.cur}</div>
    <div class="o">original : <span class="serif">{card.orig}</span></div>
    <div class="ch">{card.chain}</div>
    {#if card.props}<div class="pr">{card.props}</div>{/if}
  </div>
{/if}

<style>
  .hc { position: fixed; z-index: 20; width: 270px; padding: 10px 12px; background: #fff; border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 6px 20px rgba(26, 28, 32, 0.12); font-size: 12px; color: var(--muted); pointer-events: none; }
  .cur { font-size: 20px; color: var(--ink); line-height: 1.2; }
  .o .serif { font-size: 15px; color: var(--ink-2); }
  .ch { margin-top: 4px; color: var(--ink-2); }
  .pr { margin-top: 4px; color: var(--amber); }
</style>
