<script lang="ts">
  import { atelier as a } from '../state.svelte';
</script>

<main class="welcome">
  <h2>Modernisation d'un texte en français ancien</h2>
  <p>Ouvrez un texte (Word, OpenDocument, TEI, texte brut) ou un projet déjà commencé. L'original n'est jamais modifié ; rien ne s'applique sans votre décision. Le travail s'enregistre dans ce navigateur et peut être téléchargé à tout moment.</p>
  <p>Aucun texte ne quitte votre machine : l'atelier fonctionne sans serveur.</p>
  <button type="button" class="btn-primary" onclick={() => (a.side = { kind: 'open' })}>Ouvrir un texte ou un projet…</button>
</main>

<style>
  .welcome { flex: 1; max-width: 40rem; margin: 64px auto; padding: 0 24px; }
  h2 { font-family: var(--serif); font-weight: 500; font-size: 28px; margin: 0 0 16px; }
  p { line-height: 1.6; color: var(--ink-2); }
</style>
