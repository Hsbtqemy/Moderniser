<script lang="ts">
  import { fmt } from '../format';
  import { atelier as a } from '../state.svelte';
  import Icon from './Icon.svelte';
  import { ruleFromCorrection } from '../../engine';

  let { w }: { w: number } = $props();

  const pc = $derived.by(() => {
    void a.rev;
    const e = a.engine!;
    const cur = e.form(w);
    const orig = e.orig(w);
    const m = e.manual(w);
    const chain = e.chain(w);
    const props = e.propositions(w);
    const counts = a.counts;
    const fid = e.doc.wordForm[w];
    let nSame = 0;
    for (let x = 0; x < e.wordCount; x++) if (e.doc.wordForm[x] === fid) nSame++;
    // forme fixée par une liste de formes définitives
    const lockRule = e.rules.find((r) => r.final && !r.off && e.decisionsOf(w).has(r.id));
    const variants = a.lexicon.variants(cur).filter((v) => v !== cur.toLowerCase());
    let combo: { form: string; label: string } | null = null;
    if (props.length > 1 && props.every((p) => !p.each)) {
      const form = e.ruleForm(w, new Map(props.map((p) => [p.ruleId, 0])));
      combo = { form, label: 'Les ' + props.length + ' propositions, dans l’ordre des règles' };
    }
    const j = e.junction(w);
    return {
      join: j ? { text: j.text, span: e.span(j.left, j.right) } : null,
      para: a.labels[e.doc.wordBlock[w]],
      cur,
      orig,
      how: m ? (m.kind === 'kept' ? 'forme conservée' : m.kind === 'variant' ? 'variante retenue' : 'correction manuelle') : cur !== orig ? 'modifié par les règles' : 'inchangé',
      manual: m,
      chain,
      lockText: lockRule ? 'Forme fixée par « ' + lockRule.label + ' » : les règles placées après n’y touchent plus.' : '',
      props: props.map((p) => ({ ...p, n: counts.get(p.ruleId) ?? 0 })),
      combo,
      variants,
      nSame,
      changed: cur !== orig,
      table: a.formsFor(w),
      established: a.isEstablished(w),
    };
  });

  let draft = $state('');
  $effect(() => {
    draft = pc.cur;
  });

  function save() {
    a.setManual(w, draft);
  }

  // Règle tirée de la correction : l'écart entre la forme donnée par les règles et la forme voulue
  function makeRule() {
    const target = draft.trim() || pc.cur;
    // forme conservée : pas d'écart à tirer (ce serait la règle inverse), une liste suffit
    const spec = pc.manual?.kind === 'kept' && target === pc.cur ? null : ruleFromCorrection(a.engine!.ruleForm(w), target, pc.orig);
    a.openEdit(null, spec ?? { kind: 'list', list: pc.orig + ' = ' + target, cat: 'Graphie' });
  }

  function same() {
    a.q = pc.orig;
    a.closeSel();
  }
</script>

<section aria-label="Fiche du mot" class="card">
  <div class="top">
    <div>
      <div class="meta">{pc.para} · fiche du mot</div>
      <div class="cur serif">{pc.join?.text ?? pc.cur}</div>
      <div class="meta">original : <span class="serif o">{pc.join?.span ?? pc.orig}</span> · {pc.join ? 'mots joints' : pc.how}</div>
    </div>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer la fiche" onclick={() => a.closeSel()}><Icon name="close" /></button>
  </div>

  <div class="kicker">Parcours</div>
  {#if !pc.chain.length}
    <div class="line muted">Forme d’origine, aucun changement.</div>
  {/if}
  {#each pc.chain as c, i (i)}
    <div class="line"><span class="serif">{c.from} → <strong>{c.to}</strong></span><span class="muted small">{c.label}</span></div>
  {/each}
  {#if pc.lockText}<div class="line muted small">{pc.lockText}</div>{/if}

  {#if pc.props.length}
    <div class="kicker">Propositions</div>
    {#each pc.props as q (q.ruleId)}
      <div class="prop">
        <div>
          <div class="serif big">→ {q.forms.join(' / ')}</div>
          <div class="muted small">{q.label}</div>
          {#if q.deps.length}<div class="small warn">Après « {q.deps.join(' », « ')} », ce mot deviendrait « {q.depForm} ».</div>{/if}
        </div>
        <div class="btns">
          {#if q.forms.length > 1}
            {#each q.forms as f, vi (vi)}
              <button type="button" class="btn serif" title={'Variante ' + (vi + 1)} onclick={() => a.applyHere(w, q.ruleId, vi)}>{f}</button>
            {/each}
          {:else}
            <button type="button" class="btn" onclick={() => a.applyHere(w, q.ruleId, 0)}>Ici</button>
          {/if}
          <button type="button" class="btn-ghost" onclick={() => a.openPreview(q.ruleId)}>Règle partout ({fmt(q.n)})</button>
        </div>
      </div>
    {/each}
    {#if pc.combo}
      <div class="prop">
        <div><div class="serif big">→ <strong>{pc.combo.form}</strong></div><div class="muted small">{pc.combo.label}</div></div>
        <button type="button" class="btn" onclick={() => a.applyAllHere(w)}>Appliquer ici</button>
      </div>
    {/if}
  {/if}

  {#if pc.variants.length}
    <div class="kicker">Autres formes possibles (lexique)</div>
    <div class="btns">
      {#each pc.variants as v (v)}
        <button type="button" class="btn serif" aria-pressed={pc.cur === v} onclick={() => a.setManual(w, v, 'variant')}>{v}</button>
      {/each}
    </div>
  {/if}

  {#if pc.join}
  <p class="muted small note">Pour corriger à la main, défaites d’abord la jonction.</p>
  <div class="btns more">
    <button type="button" class="btn-ghost" onclick={() => a.unjoin(w)}>Défaire la jonction</button>
  </div>
  {:else}
  <div class="kicker">Corriger à la main</div>
  <form class="man" onsubmit={(e) => { e.preventDefault(); save(); }}>
    <input id="draft" class="field field-serif" type="text" aria-label="Nouvelle forme" bind:value={draft} />
    <button type="submit" class="btn-primary" disabled={!draft.trim() || draft.trim() === pc.cur}>Enregistrer</button>
  </form>
  <div class="btns more">
    {#if pc.changed}<button type="button" class="btn-ghost" onclick={() => a.restoreOrig(w)}>Rétablir l’original</button>{/if}
    {#if pc.manual}<button type="button" class="btn-ghost" onclick={() => a.clearManual(w)}>Retirer la correction</button>{/if}
    {#if pc.nSame > 1}<button type="button" class="btn-ghost" onclick={same}>« {pc.orig} » ailleurs ({fmt(pc.nSame - 1)})</button>{/if}
    <button type="button" class="btn-ghost" onclick={makeRule}>{pc.manual?.kind === 'manual' || (draft.trim() && draft.trim() !== pc.cur) ? 'En faire une règle' : 'Créer une règle depuis ce mot'}</button>
    {#if (pc.changed || pc.manual) && !pc.established}<button type="button" class="btn-ghost" onclick={() => a.establishWord(w)}>Établir « {pc.cur} »</button>{/if}
  </div>
  {#if pc.established}
    <p class="muted small note">Forme établie dans votre table.</p>
  {:else if pc.table.length}
    <p class="muted small note">Votre table : <span class="serif">{pc.table.join(' / ')}</span></p>
  {/if}
  {/if}
</section>

<style>
  .card { display: flex; flex-direction: column; }
  .top { display: flex; justify-content: space-between; gap: 8px; }
  .meta { font-size: 12px; color: var(--muted); }
  .cur { font-size: 28px; line-height: 1.2; margin: 2px 0; }
  .o { font-size: 16px; color: var(--ink-2); }
  .line { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 4px 0; border-bottom: 1px solid var(--line-2); font-size: 15px; }
  .line > .serif { white-space: nowrap; }
  .note { margin: 8px 0 0; }
  .muted { color: var(--muted); }
  .small { font-size: 12px; }
  .big { font-size: 17px; }
  .prop { display: flex; flex-direction: column; gap: 6px; padding: 8px 0; border-bottom: 1px solid var(--line-2); }
  .btns { display: flex; flex-wrap: wrap; gap: 6px; }
  .btns .serif { font-size: 16px; }
  .man { display: flex; gap: 8px; }
  .more { margin: 8px -8px 0; gap: 2px; }
</style>
