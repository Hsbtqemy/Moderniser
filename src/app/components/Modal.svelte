<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  let { title, note, onclose, children }: { title: string; note?: Snippet; onclose: () => void; children: Snippet } = $props();

  const modal = (node: HTMLDialogElement) => {
    node.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      onclose();
    };
    node.addEventListener('cancel', onCancel);
    return () => {
      node.removeEventListener('cancel', onCancel);
      if (node.open) node.close();
    };
  };
</script>

<dialog class="dlg" aria-labelledby="fenetre-titre" {@attach modal}>
  <header class="head">
    <div>
      <h2 id="fenetre-titre" class="title">{title}</h2>
      {#if note}<p class="note">{@render note()}</p>{/if}
    </div>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer" onclick={onclose}><Icon name="close" /></button>
  </header>
  {@render children()}
</dialog>

<style>
  .dlg { width: min(920px, 94vw); height: min(780px, 90vh); padding: 0; border: 1px solid var(--line); border-radius: 12px; box-shadow: 0 20px 60px rgba(20, 22, 26, 0.18); color: var(--ink); background: #fff; }
  .dlg[open] { display: flex; flex-direction: column; }
  .dlg::backdrop { background: rgba(26, 28, 32, 0.35); }
  .head { flex: none; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 18px 24px 10px; }
  .title { margin: 0 0 4px; font-family: var(--serif); font-weight: 500; font-size: 24px; }
  .head .note { margin: 0; max-width: 60ch; }
</style>
