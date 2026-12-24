<script lang="ts">
  import { atelier as a, type LeftTab } from '../state.svelte';
  import { EXAMPLE_PROFILE } from '../sample';
  import { ALL_RULES, FORMS_PROFILE } from '../../engine';
  import Icon from './Icon.svelte';

  const tabs: Array<{ id: LeftTab; label: string }> = [
    { id: 'regles', label: 'Règles' },
    { id: 'plan', label: 'Plan' },
    { id: 'profils', label: 'Profils' },
  ];

  const shortProf = (id: string | undefined) => {
    if (!id || id === 'texte') return 'Ce texte';
    if (id === FORMS_PROFILE) return 'Votre table';
    const n = a.profileName(id);
    return n.length > 24 ? n.slice(0, 23) + '…' : n;
  };

  const plan = $derived.by(() => {
    const d = a.doc;
    if (!d) return [];
    const rv = a.review;
    const cs = a.sectionOf(a.cur);
    return a.heads.map((h, k) => {
      const lv = d.blocks[h].level ?? 1;
      let end = d.blocks.length - 1;
      for (let i = h + 1; i < d.blocks.length; i++)
        if (d.blocks[i].role === 'head' && (d.blocks[i].level ?? 1) <= lv) {
          end = i - 1;
          break;
        }
      let done = 0;
      for (let i = h; i <= end; i++) if (rv.get(i) === 'done') done++;
      void k;
      return { h, lv, label: a.blockPlain(h) || '(titre vide)', meta: done + '/' + (end - h + 1), on: cs === h };
    });
  });

  const nDone = $derived([...a.review.values()].filter((x) => x === 'done').length);
  const nAgain = $derived([...a.review.values()].filter((x) => x === 'again').length);

  // le moteur n'est pas réactif : la liste suit le compteur de changements (copie, pour que l'affichage la voie changer)
  const rules = $derived.by(() => {
    void a.rev;
    return [...(a.engine?.rules ?? [])];
  });
  const nRules = $derived(rules.length);
  const nProps = $derived([...a.counts.values()].some((n) => n > 0));
  const profRules = (id: string) => a.engine?.ruleDefs.filter((r) => (r.prof ?? 'texte') === id).length ?? 0;
  const exampleLoaded = $derived(a.profils.some((p) => p.id === EXAMPLE_PROFILE.profil.id));
  let err = $state('');

  function loadExample() {
    err = '';
    try {
      a.adoptProfile(EXAMPLE_PROFILE, null);
    } catch (e) {
      err = (e as Error).message;
    }
  }
</script>

<aside class="left" aria-label="Règles, plan et profils">
  <div role="tablist" aria-label="Volet gauche" class="segs">
    {#each tabs as t (t.id)}
      <button type="button" role="tab" class="seg" id={'onglet-' + t.id} aria-selected={a.leftTab === t.id} aria-controls="volet-gauche" onclick={() => (a.leftTab = t.id)}>{t.label}</button>
    {/each}
  </div>

  <div id="volet-gauche" role="tabpanel" aria-labelledby={'onglet-' + a.leftTab} class="panel">
    {#if a.leftTab === 'regles'}
      {#if nRules}
      <section>
        <h2 class="h2">Travailler sur</h2>
        <div role="group" aria-label="Portée : partie du texte où les règles s'appliquent" class="segs scopes">
          {#each a.scopes as s (String(s.v))}
            <button type="button" class="seg" aria-pressed={a.scope === s.v} title={s.label} onclick={() => a.setScope(s.v)}>{s.label}</button>
          {/each}
        </div>
      </section>
      {/if}
      <section>
        <div class="head">
          <h2 class="h2">Règles</h2>
          <button type="button" class="btn" onclick={() => a.openEdit(null)}><Icon name="plus" size={14} />Nouvelle règle</button>
        </div>
        <button type="button" class="btn-link analyse" onclick={() => a.openAnalyse()}>Analyser le texte pour proposer des règles…</button>
        <button type="button" class="btn-link analyse" onclick={() => a.openForms()}>Formes établies et cohérence…</button>
        {#if a.engine && nRules}
          <button type="button" class="btn-primary all" disabled={!nProps} aria-pressed={a.preview?.kind === 'rule' && a.preview.ruleId === ALL_RULES} onclick={() => a.openPreview(ALL_RULES)}>Vérifier les changements</button>
          <div class="occ">occurrences</div>
          <div class="rules">
            {#each rules as r, i (r.id)}
              {const n = $derived(a.counts.get(r.id) ?? 0)}
              <div class="rule">
                <button
                  type="button"
                  class="row"
                  disabled={!n || r.off}
                  aria-pressed={a.preview?.kind === 'rule' && a.preview.ruleId === r.id}
                  onclick={() => a.openPreview(r.id)}
                  title={r.off ? 'Désactivée dans ce texte' : n ? 'Voir les changements proposés' : 'Aucun changement proposé dans cette portée'}
                >
                  <span class="rl">
                    <span class="num">{i + 1}</span>
                    <span class={["lbl", { off: r.off }]}>
                      <span class="serif name">{r.label}</span>
                      <span class="prof">{shortProf(r.def.prof)}{r.off ? ' · désactivée' : ''}{r.each ? ' · au cas par cas' : ''}</span>
                    </span>
                  </span>
                  <span class="n">{r.off ? '—' : n.toLocaleString('fr-FR')}</span>
                </button>
                <button type="button" class="btn-ghost icon-btn" aria-label={'Modifier la règle ' + r.label} title="Modifier" onclick={() => a.openEdit(r.id)}>
                  <Icon name={a.isLocked(r.def) ? 'lock' : 'edit'} size={14} />
                </button>
              </div>
            {/each}
          </div>
        {:else}
          <p class="note">Aucune règle pour l'instant.</p>
          {#if !exampleLoaded}<button type="button" class="btn-link" onclick={loadExample}>Charger les règles d'exemple</button>{/if}
          {#if err}<p class="note bad">{err}</p>{/if}
        {/if}
      </section>
    {:else if a.leftTab === 'plan'}
      <p class="stat"><strong>{nDone} / {a.doc?.blocks.length ?? 0}</strong> blocs relus{#if nAgain}<span class="warn"> · {nAgain} à revoir</span>{/if}</p>
      {#if plan.length}
        <nav aria-label="Plan du texte">
          <div class="head"><h2 class="h2">Sections</h2><span class="note">relus</span></div>
          <div class="rules">
            {#each plan as pl (pl.h)}
              <button type="button" class="row" aria-current={pl.on} style={'padding-left:' + (8 + (pl.lv - 1) * 12) + 'px'} onclick={() => a.goTo(pl.h)}>
                <span class="pl" title={pl.label}>{pl.label}</span><span class="n">{pl.meta}</span>
              </button>
            {/each}
          </div>
        </nav>
      {:else}
        <p class="note">Pas de titres : le plan suit les styles Titre 1, 2, 3 du document importé.</p>
      {/if}
    {:else}
      <section>
        <h2 class="h2">Profils</h2>
        {#each a.profils.filter((p) => p.id !== FORMS_PROFILE) as p (p.id)}
          <div class="prow">
            <span><span class="pname">{p.nom}</span>{#if p.version}<span class="note"> · v{p.version}</span>{/if}</span>
            <span class="note">{profRules(p.id)} règle(s)</span>
          </div>
        {/each}
        <p class="note">Règles verrouillées : copiez-en une dans ce texte pour la changer. Un profil se charge ou se met à jour depuis <button type="button" class="btn-link" onclick={() => { a.side = { kind: 'open', tab: 'profil' }; a.rightOpen = true; }}>Ouvrir un profil</button>, et s'exporte depuis Exporter….</p>
        {#if !exampleLoaded}
          <div class="kicker">Profil d'exemple</div>
          <p class="note">{EXAMPLE_PROFILE.profil.nom} : {EXAMPLE_PROFILE.regles.length} règles pour essayer l'atelier.</p>
          <button type="button" class="btn" onclick={loadExample}>Charger l'exemple</button>
          {#if err}<p class="note bad">{err}</p>{/if}
        {/if}
      </section>
      <section>
        <h2 class="h2">Formes établies</h2>
        <p class="note">{a.forms.size.toLocaleString('fr-FR')} forme(s), communes à tous vos textes. <button type="button" class="btn-link" onclick={() => a.openForms()}>Ouvrir la table…</button></p>
      </section>
      <section>
        <h2 class="h2">Lexique</h2>
        {#if a.lexiconStatus === 'chargement'}
          <p class="note">Chargement du lexique…</p>
        {:else if a.lexiconName}
          <p class="note"><span class="pname">{a.lexiconName}</span><br />{a.lexicon.size.toLocaleString('fr-FR')} formes{a.lexiconBundled ? ' · fourni avec l’atelier' : ' · lexique personnel'}</p>
        {:else}
          <p class="note">Aucun lexique : la règle d'accents ne propose rien.</p>
        {/if}
        <p class="note">Sert aux accents, à l'assistant et au repérage dans l'aperçu. Un autre lexique (une forme par ligne) peut <button type="button" class="btn-link" onclick={() => { a.side = { kind: 'open', tab: 'lexique' }; a.rightOpen = true; }}>le remplacer</button>.</p>
        {#if !a.lexiconBundled && a.lexiconStatus !== 'chargement'}
          <button type="button" class="btn" onclick={() => a.useBundledLexicon()}>Revenir au lexique fourni</button>
        {/if}
      </section>
    {/if}
  </div>
</aside>

<style>
  .left { flex: 0 0 280px; min-width: 0; background: var(--paper-2); border-right: 1px solid var(--line); padding: 14px; display: flex; flex-direction: column; gap: 16px; overflow-y: auto; }
  .panel { display: flex; flex-direction: column; gap: 20px; }
  .scopes { margin-top: 8px; }
  .scopes .seg { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
  .analyse { display: block; margin: 0 0 6px; text-align: left; }
  .all { width: 100%; justify-content: center; margin: 6px 0; }
  .occ { text-align: right; font-size: 12px; color: var(--muted); margin: 4px 44px 4px 0; }
  .rules { display: flex; flex-direction: column; gap: 1px; margin: 0 -8px; }
  .rule { display: flex; align-items: center; gap: 2px; }
  .rl { display: flex; gap: 8px; min-width: 0; }
  .num { flex: none; width: 16px; font-size: 12px; color: var(--muted); padding-top: 3px; }
  .lbl { display: flex; flex-direction: column; min-width: 0; }
  .lbl.off .name { text-decoration: line-through; color: var(--faint); }
  .name { font-size: 16px; line-height: 1.25; overflow-wrap: anywhere; }
  .prof { font-size: 11px; color: var(--muted); }
  .n { flex: none; font-size: 12px; color: var(--muted); padding-top: 3px; }
  .pl { min-width: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .stat { margin: 0; font-size: 13px; color: var(--muted); }
  .stat strong { color: var(--ink); }
  .prow { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 6px 0; border-bottom: 1px solid #edebe6; }
  .pname { font-size: 13px; font-weight: 500; }
  section > .h2 { margin-bottom: 6px; }
</style>
