<script lang="ts">
  import { count } from '../format';
  import { atelier as a } from '../state.svelte';

  const ops = $derived.by(() => {
    void a.rev;
    // copies : une opération annulée est modifiée sur place, il faut un nouvel objet pour que l'affichage suive
    return (a.engine?.journal ?? []).filter((o) => o.entries.length).map((o) => ({ ...o, n: new Set(o.entries.map((x) => x.w)).size })).reverse();
  });
  const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
</script>

<div class="j">
  {#if !ops.length}
    <p class="note">Aucune opération pour l’instant.</p>
  {/if}
  {#each ops as op (op.id)}
    <div class={["op", { undone: op.undone }]}>
      <div class="l1"><span class="serif">{op.label}</span><span class="note">n° {op.id}</span></div>
      <div class="note">
        {op.type === 'rule' ? 'Règle' : 'Main'} · {count(op.n, 'mot')}{op.scopeLabel ? ' · ' + op.scopeLabel : ''} · {when(op.at)}{op.undone ? ' · annulée' : ''}
      </div>
      {#if !op.undone}<button type="button" class="btn-link" onclick={() => a.undo(op.id)}>Annuler l’opération</button>{/if}
    </div>
  {/each}
</div>

<style>
  .op { padding: 8px 0; border-bottom: 1px solid var(--line-2); }
  .op.undone .l1 { color: var(--muted); text-decoration: line-through; }
  .l1 { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
  .l1 .serif { font-size: 16px; }
  .note { margin: 0; }
</style>
