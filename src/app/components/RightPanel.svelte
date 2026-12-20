<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import OpenPanel from './OpenPanel.svelte';
  import ExportPanel from './ExportPanel.svelte';
  import RuleEditor from './RuleEditor.svelte';
  import WordCard from './WordCard.svelte';
  import Preview from './Preview.svelte';
  import Journal from './Journal.svelte';

  const nOps = $derived.by(() => {
    void a.rev;
    return a.engine?.journal.filter((o) => o.entries.length).length ?? 0;
  });
</script>

<div class={["right", { wide: !a.engine }]} aria-label="Volet de travail">
  {#if a.side?.kind === 'open'}
    <OpenPanel />
  {:else if a.side?.kind === 'export'}
    <ExportPanel />
  {:else if a.edit}
    {#key a.edit.id}<RuleEditor />{/key}
  {:else if a.sel !== null}
    {#key a.sel}<WordCard w={a.sel} />{/key}
  {/if}

  {#if a.sug && !a.side && !a.edit}
    <section class="sug">
      <div>« <em class="serif">{a.sug.orig}</em> » apparaît encore <strong>{a.sug.words.length}</strong> fois. Appliquer aussi « <em class="serif">{a.sug.text}</em> » ailleurs ?</div>
      <div class="btns">
        <button type="button" class="btn" onclick={() => a.previewSuggestion()}>Voir ces occurrences</button>
        <button type="button" class="btn-ghost" onclick={() => (a.sug = null)}>Non merci</button>
      </div>
    </section>
  {/if}

  {#if a.engine && !a.side}
    <section class="work">
      <div role="group" aria-label="Panneau" class="segs">
        <button type="button" class="seg" aria-pressed={a.tab === 'apercu'} onclick={() => (a.tab = 'apercu')}>Aperçu</button>
        <button type="button" class="seg" aria-pressed={a.tab === 'journal'} onclick={() => (a.tab = 'journal')}>Journal · {nOps}</button>
      </div>
      {#if a.tab === 'apercu'}<Preview />{:else}<Journal />{/if}
    </section>
  {/if}
</div>

<style>
  .right { flex: 0 0 380px; min-width: 0; border-left: 1px solid var(--line); background: #fff; display: flex; flex-direction: column; overflow-y: auto; }
  .right.wide { flex-basis: 460px; }
  .right > :global(section) { padding: 16px; border-bottom: 1px solid var(--line); }
  .sug { background: var(--paper-2); font-size: 13px; line-height: 1.5; }
  .sug .serif { font-size: 15px; }
  .btns { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .work { flex: 1; display: flex; flex-direction: column; gap: 12px; border-bottom: 0 !important; }
</style>
