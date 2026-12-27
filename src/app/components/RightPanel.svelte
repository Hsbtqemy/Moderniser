<script lang="ts">
  import { fmt } from '../format';
  import { atelier as a } from '../state.svelte';
  import OpenPanel from './OpenPanel.svelte';
  import ExportPanel from './ExportPanel.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import WordCard from './WordCard.svelte';
  import Preview from './Preview.svelte';
  import Rest from './Rest.svelte';
  import Journal from './Journal.svelte';

  const nOps = $derived.by(() => {
    void a.rev;
    return a.engine?.journal.filter((o) => o.entries.length).length ?? 0;
  });

  // la fiche d'un mot s'ouvre au-dessus de la liste des mots non reconnus : la montrer, même liste défilée
  let panel: HTMLElement | undefined = $state();
  $effect(() => {
    if (a.sel !== null && a.tab === 'restes' && panel) panel.scrollTop = 0;
  });
</script>

<aside class={["right", { wide: !a.engine || a.home }]} aria-label="Volet de travail" bind:this={panel}>
  {#if a.side?.kind === 'open'}
    {#key a.side.tab}<OpenPanel />{/key}
  {:else if a.side?.kind === 'export'}
    <ExportPanel />
  {:else if a.edit}
    {#key a.edit.id}<RuleEditor />{/key}
  {:else if a.sel !== null}
    {#key a.sel}<WordCard w={a.sel} />{/key}
  {/if}

  {#if a.sug && !a.side && !a.edit}
    <section class="sug">
      <div>« <em class="serif">{a.sug.orig}</em> » apparaît encore <strong>{fmt(a.sug.words.length)}</strong> fois. Appliquer aussi « <em class="serif">{a.sug.text}</em> » ailleurs ?</div>
      <div class="btns">
        <button type="button" class="btn" onclick={() => a.previewSuggestion()}>Voir ces occurrences</button>
        <button type="button" class="btn-ghost" onclick={() => (a.sug = null)}>Non merci</button>
      </div>
    </section>
  {/if}

  <!-- pendant l'écriture d'une règle ou sur la fiche d'un mot, rien à dire tant qu'aucun aperçu n'est ouvert -->
  {#if a.engine && !a.side && !((a.edit || a.sel !== null) && !a.preview && !(a.tab === 'journal' && nOps) && a.tab !== 'restes')}
    <section class="work">
      <!-- le journal n'apparaît qu'une fois quelque chose appliqué -->
      {#if nOps || a.tab === 'restes'}
        <div role="group" aria-label="Panneau" class="segs">
          <button type="button" class="seg" aria-pressed={a.tab === 'apercu'} onclick={() => (a.tab = 'apercu')}>Aperçu</button>
          <button type="button" class="seg" aria-pressed={a.tab === 'restes'} onclick={() => a.openRest()}>Non reconnus</button>
          {#if nOps}<button type="button" class="seg" aria-pressed={a.tab === 'journal'} onclick={() => (a.tab = 'journal')}>Journal · {nOps}</button>{/if}
        </div>
      {/if}
      {#if a.tab === 'journal' && nOps}<Journal />{:else if a.tab === 'restes'}<Rest />{:else}<Preview />{/if}
    </section>
  {/if}
</aside>

<style>
  .right { flex: 0 0 380px; min-width: 0; border-left: 1px solid var(--line); background: #fff; display: flex; flex-direction: column; overflow-y: auto; }
  .right.wide { flex-basis: 460px; }
  .right > :global(section) { padding: 16px; border-bottom: 1px solid var(--line); }
  .sug { background: var(--paper-2); font-size: 13px; line-height: 1.5; }
  .sug .serif { font-size: 15px; }
  .btns { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .work { flex: 1; display: flex; flex-direction: column; gap: 12px; border-bottom: 0 !important; }
  @media (max-width: 1179px) {
    .right { flex-basis: 330px; }
  }
  @media (max-width: 899px) {
    .right, .right.wide { flex: 0 1 auto; max-height: 45%; border-left: 0; border-top: 1px solid var(--line); }
  }
</style>
