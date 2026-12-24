<script lang="ts">
  // Titre d'une rubrique, avec la case qui coche ou décoche tout ce qu'elle contient.
  interface Props {
    title: string;
    /** Nombre affiché après le titre. */
    count?: number;
    /** Éléments que l'on peut retenir, et ceux qui le sont. */
    can?: number;
    kept?: number;
    /** Sans elle, le titre n'a pas de case. */
    onkeep?: (on: boolean) => void;
  }
  let { title, count, can = 0, kept = 0, onkeep }: Props = $props();
</script>

<h3 class="sec">
  <label>
    {#if onkeep}<input type="checkbox" checked={can > 0 && kept === can} indeterminate={kept > 0 && kept < can} disabled={!can} onchange={() => onkeep(kept < can)} />{/if}
    <span>{title}</span>
    {#if count !== undefined}<span class="n">{count.toLocaleString('fr-FR')}</span>{/if}
  </label>
</h3>

<style>
  .sec { margin: 0; background: var(--seg); border-bottom: 1px solid var(--line); font-size: 13px; font-weight: 600; color: var(--ink); }
  label { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 0 var(--sec-pad, 16px); }
  label:has(input:enabled) { cursor: pointer; }
  input { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--blue); }
  .n { font-size: 12px; font-weight: 400; color: var(--muted); }
</style>
