<script lang="ts">
  import { fmt } from '../format';
  import { atelier as a, type LeftTab } from '../state.svelte';
  import { ALL_RULES, FORMS_RULE, FORMS_PROFILE } from '../../engine';
  import Icon from './Icon.svelte';

  const tabs: Array<{ id: LeftTab; label: string }> = [
    { id: 'regles', label: 'Règles' },
    { id: 'plan', label: 'Plan' },
  ];

  const profName = (id: string | undefined) => {
    if (!id || id === 'texte') return 'Ce texte';
    if (id === FORMS_PROFILE) return 'Votre table';
    return a.profileName(id);
  };

  // onglets au clavier : flèches gauche et droite
  function onTabKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    a.leftTab = a.leftTab === 'regles' ? 'plan' : 'regles';
    document.getElementById('onglet-' + a.leftTab)?.focus();
  }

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
</script>

<aside class="left" aria-label="Règles et plan">
  <div role="tablist" aria-label="Volet gauche" class="segs">
    {#each tabs as t (t.id)}
      <button type="button" role="tab" class="seg" id={'onglet-' + t.id} aria-selected={a.leftTab === t.id} aria-controls="volet-gauche" tabindex={a.leftTab === t.id ? 0 : -1} onkeydown={onTabKey} onclick={() => (a.leftTab = t.id)}>{t.label}</button>
    {/each}
  </div>

  <div id="volet-gauche" role="tabpanel" aria-labelledby={'onglet-' + a.leftTab} class="panel">
    {#if a.leftTab === 'regles'}
      {#if nRules}
      <section>
        <label class="h2" for="portee">Travailler sur</label>
        <select id="portee" class="field scope" value={String(a.scope)} onchange={(e) => { const s = a.scopes.find((x) => String(x.v) === (e.target as HTMLSelectElement).value); if (s) a.setScope(s.v); }}>
          {#each a.scopes as s (String(s.v))}<option value={String(s.v)}>{s.label}</option>{/each}
        </select>
      </section>
      {/if}
      <section>
        <div class="head">
          <h2 class="h2">Règles</h2>
          <button type="button" class="btn" onclick={() => a.openEdit(null)}><Icon name="plus" size={14} />Nouvelle règle</button>
        </div>
        <button type="button" class="btn-link analyse" onclick={() => a.openAnalyse()}>Analyser le texte…</button>
        <button type="button" class="btn-link analyse" onclick={() => a.openForms()}>Formes établies…</button>
        <button type="button" class="btn-link analyse" onclick={() => a.openImport()}>Profil ou lexique…</button>
        {#if a.engine && nRules}
          <button type="button" class="btn-primary all" disabled={!nProps} aria-pressed={a.preview?.kind === 'rule' && a.preview.ruleId === ALL_RULES} onclick={() => a.openPreview(ALL_RULES)}>Vérifier les changements</button>
          {#if a.rest.n}<button type="button" class="btn all rest" aria-pressed={a.tab === 'restes' && a.rightOpen && !a.side} onclick={() => a.openRest()}>Mots non reconnus ({fmt(a.rest.n)})</button>{/if}
          <div class="rules">
            {#each rules as r, i (r.id)}
              {const n = $derived(a.counts.get(r.id) ?? 0)}
              {#if i === 0 || rules[i - 1].def.prof !== r.def.prof}
                <div class="grp"><span>{profName(r.def.prof)}</span>{#if i === 0}<span class="occ">occurrences</span>{/if}</div>
              {/if}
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
                      {#if r.off || r.each}<span class="prof">{[r.off && 'désactivée', r.each && 'au cas par cas'].filter(Boolean).join(' · ')}</span>{/if}
                    </span>
                  </span>
                  <span class="n">{r.off ? '—' : fmt(n)}</span>
                </button>
                <button type="button" class="btn-ghost icon-btn" aria-label={'Modifier la règle ' + r.label} title="Modifier" onclick={() => a.openEdit(r.id)}>
                  <Icon name={a.isLocked(r.def) && r.id !== FORMS_RULE ? 'lock' : 'edit'} size={14} />
                </button>
              </div>
            {/each}
          </div>
        {:else}
          <p class="note">Aucune règle pour l’instant.</p>
        {/if}
      </section>
    {:else}
      <p class="stat"><strong>{fmt(nDone)} / {fmt(a.doc?.blocks.length ?? 0)}</strong> blocs relus{#if nAgain}<span class="warn"> · {nAgain} à revoir</span>{/if}</p>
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
    {/if}
  </div>
</aside>

<style>
  .left { flex: 0 0 280px; min-width: 0; background: var(--paper-2); border-right: 1px solid var(--line); padding: 14px; display: flex; flex-direction: column; gap: 16px; overflow-y: auto; }
  .panel { display: flex; flex-direction: column; gap: 20px; }
  .scope { margin-top: 6px; font-size: 13px; text-overflow: ellipsis; }
  .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
  .analyse { display: block; margin: 0 0 6px; text-align: left; }
  .all { width: 100%; justify-content: center; margin: 6px 0; }
  .all.rest { margin-top: 0; }
  .grp { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 10px 8px 4px; font-size: 12px; font-weight: 600; color: var(--muted); }
  .occ { flex: none; margin-right: 34px; font-weight: 400; }
  .rules { display: flex; flex-direction: column; gap: 1px; margin: 0 -8px; }
  .rule { display: flex; align-items: center; gap: 2px; }
  .rl { display: flex; gap: 8px; min-width: 0; }
  .num { flex: none; width: 16px; font-size: 12px; color: var(--muted); padding-top: 3px; }
  .lbl { display: flex; flex-direction: column; min-width: 0; }
  .lbl.off .name { text-decoration: line-through; }
  .name { font-size: 16px; line-height: 1.25; overflow-wrap: anywhere; }
  .prof { font-size: 12px; color: var(--muted); }
  .n { flex: none; font-size: 12px; color: var(--muted); padding-top: 3px; }
  .pl { min-width: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .stat { margin: 0; font-size: 13px; color: var(--muted); }
  .stat strong { color: var(--ink); }
  @media (max-width: 1179px) {
    .left { flex-basis: 236px; }
  }
  @media (max-width: 899px) {
    .left { flex: 0 1 auto; max-height: 40%; border-right: 0; border-bottom: 1px solid var(--line); }
  }
</style>
