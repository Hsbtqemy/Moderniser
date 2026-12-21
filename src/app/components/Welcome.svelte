<script lang="ts">
  import { atelier as a } from '../state.svelte';
</script>

<main class="welcome">
  <h2>Modernisation d'un texte en français ancien</h2>
  <p>Vous écrivez des règles, l'atelier montre ce qu'elles changeraient, vous choisissez ce qui s'applique. L'original n'est jamais modifié, et votre texte ne quitte pas ce navigateur.</p>
  <div class="btns">
    <button type="button" class="btn-primary" onclick={() => (a.side = { kind: 'open', tab: 'texte' })}>Ouvrir mon texte…</button>
    <button type="button" class="btn" onclick={() => a.openSample()}>Essayer avec un exemple</button>
  </div>
  <p class="note">L'exemple : le début du <em>Discours de la méthode</em> (Descartes, 1637) et six chapitres de l'<em>Introduction à la vie dévote</em> (François de Sales, 1641), environ 7 700 mots en parties et chapitres, avec quelques règles toutes prêtes. Un travail déjà commencé se rouvre depuis <button type="button" class="btn-link" onclick={() => (a.side = { kind: 'open', tab: 'projet' })}>Ouvrir un projet</button>.</p>
</main>

<style>
  .welcome { flex: 1; max-width: 40rem; margin: 64px auto; padding: 0 24px; }
  h2 { font-family: var(--serif); font-weight: 500; font-size: 28px; margin: 0 0 16px; }
  p { line-height: 1.6; color: var(--ink-2); }
  .btns { display: flex; flex-wrap: wrap; gap: 12px; margin: 24px 0 16px; }
  .note { font-size: 13px; color: var(--muted); }
</style>
