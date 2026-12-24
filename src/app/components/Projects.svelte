<script lang="ts">
  import { count, when } from '../format';
  import { atelier as a, SAMPLE_PROJECT } from '../state.svelte';

  /** Projet dont on demande la suppression. */
  let asking = $state('');
  const hasSample = $derived(a.projects.some((p) => p.id === SAMPLE_PROJECT));
  const meta = (p: (typeof a.projects)[number]) =>
    [p.words && count(p.words, 'mot'), p.modified && count(p.modified, 'mot modernisé', 'mots modernisés'), p.at && 'modifié ' + when(p.at)].filter(Boolean).join(' · ');

  async function remove(id: string) {
    asking = '';
    await a.removeProject(id);
  }
</script>

<main class="projects">
  <div class="page">
    {#if a.projects.length}
      <h2>Mes projets</h2>
    {:else}
      <h2>Modernisation d’un texte en français ancien</h2>
      <p>Vous écrivez des règles, l’atelier montre ce qu’elles changeraient, vous choisissez ce qui s’applique. L’original n’est jamais modifié, et votre texte ne quitte pas ce navigateur.</p>
    {/if}
    <div class="btns">
      <button type="button" class="btn-primary" onclick={() => (a.side = { kind: 'open', tab: 'texte' })}>Nouveau projet…</button>
      <button type="button" class="btn" onclick={() => (a.side = { kind: 'open', tab: 'projet' })}>Ouvrir un fichier de projet…</button>
      {#if !hasSample}<button type="button" class="btn" onclick={() => a.startSample()}>Essayer avec un exemple</button>{/if}
    </div>
    {#if a.projects.length}
      <ul>
        {#each a.projects as p (p.id)}
          <li>
            {#if asking === p.id}
              <div class="ask" role="alertdialog" aria-label="Supprimer le projet">
                <span>Supprimer « {p.title} » de ce navigateur ? Texte et décisions seront perdus.</span>
                <span class="yn">
                  <button type="button" class="btn btn-danger" onclick={() => remove(p.id)}>Supprimer</button>
                  <!-- svelte-ignore a11y_autofocus -->
                  <button type="button" class="btn" autofocus onclick={() => (asking = '')}>Annuler</button>
                </span>
              </div>
            {:else}
              <button type="button" class="row open" disabled={!!a.opening} onclick={() => a.openStored(p.id)}>
                <span class="serif title">{p.title}</span>
                <span class="meta">{a.opening === p.id ? 'Ouverture…' : meta(p)}</span>
              </button>
              <button type="button" class="btn-ghost" disabled={!!a.opening} aria-label={'Supprimer ' + p.title} onclick={() => (asking = p.id)}>Supprimer</button>
            {/if}
          </li>
        {/each}
      </ul>
      <p class="note">Les projets sont gardés dans ce navigateur, sur cet ordinateur. Pour une copie ailleurs : « Enregistrer le projet », dans le projet.</p>
    {:else}
      <p class="note">L’exemple : le début du <em>Discours de la méthode</em> (Descartes, 1637) et six chapitres de l’<em>Introduction à la vie dévote</em> (François de Sales, 1641), avec quelques règles toutes prêtes.</p>
    {/if}
  </div>
</main>

<style>
  .projects { flex: 1; min-width: 0; overflow-y: auto; }
  .page { max-width: 44rem; margin: 64px auto; padding: 0 24px; }
  h2 { font-family: var(--serif); font-weight: 500; font-size: 30px; line-height: 1.2; margin: 0 0 16px; text-wrap: balance; }
  p { line-height: 1.6; color: var(--ink-2); }
  .btns { display: flex; flex-wrap: wrap; gap: 8px; margin: 24px 0 16px; }
  ul { list-style: none; margin: 24px 0 16px; padding: 0; border-top: 1px solid var(--line-2); }
  li { display: flex; align-items: center; gap: 8px; min-height: 64px; border-bottom: 1px solid var(--line-2); }
  .open { flex: 1; min-width: 0; flex-direction: column; gap: 2px; padding: 8px; }
  .title { font-size: 19px; line-height: 1.25; overflow-wrap: anywhere; }
  .meta { font-size: 13px; color: var(--muted); }
  .ask { flex: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding: 8px; font-size: 13px; }
  .yn { display: flex; gap: 8px; }
  .note { font-size: 13px; color: var(--muted); }
</style>
