<script lang="ts">
  import { atelier as a, CATS } from '../state.svelte';
  import { autoLabel, joinWords, type Context, type Link, type Position, type RuleDef } from '../../engine';
  import { untrack } from 'svelte';
  import Icon from './Icon.svelte';

  const ed = $derived(a.edit!);
  const r = $derived(ed.r);
  const locked = $derived(a.isLocked(r));
  const idx = $derived.by(() => {
    void a.rev;
    return a.editIndex();
  });
  const nRules = $derived(a.engine?.ruleDefs.length ?? 0);
  const live = $derived(a.liveEdit);
  const check = $derived(a.checkExamples(r));
  const applied = $derived.by(() => {
    void a.rev;
    return ed.isNew ? 0 : (a.engine?.wordsWithDecision(ed.id).length ?? 0);
  });

  const groups = $derived.by(() => {
    const g = new Map<string, { orig: string; after: string; n: number }>();
    for (const it of live?.items ?? []) {
      const o = it.w2 !== undefined ? a.engine!.span(it.w, it.w2) : a.engine!.orig(it.w);
      const after = it.forms.join(' / ');
      const k = o + '\u0001' + after;
      const x = g.get(k);
      if (x) x.n++;
      else g.set(k, { orig: o, after, n: 1 });
    }
    return [...g.values()].sort((x, y) => y.n - x.n);
  });
  let groupsShown = $state(12);

  const hasVariants = $derived(r.kind === 'lex' || (r.kind === 'sub' && (r.to ?? '').includes('/')) || ((r.kind === 'list' || r.kind === 'join') && /=[^\n]*\//.test(r.list ?? '')));
  const cantSave = $derived(
    r.kind === 'sub' ? !r.from : r.kind === 'list' ? !(r.list ?? '').includes('=') : r.kind === 'join' ? !(r.left?.trim() && r.right?.trim()) && !(r.list ?? '').includes('=') : false,
  );
  const LINKS: Array<{ v: Link; label: string }> = [
    { v: 'hyphen', label: 'Trait d’union' },
    { v: 'solid', label: 'Soudés' },
    { v: 'space', label: 'Séparés' },
  ];

  const POS: Array<{ v: Position; label: string }> = [
    { v: 'any', label: 'Partout' },
    { v: 'start', label: 'Début' },
    { v: 'end', label: 'Fin' },
    { v: 'word', label: 'Mot entier' },
  ];

  const set = (patch: Partial<RuleDef>) => a.patchEdit(patch);
  const val = (e: Event) => (e.target as HTMLInputElement).value;

  // Frappe : l'effet suit la saisie, après un court temps de repos (le calcul porte sur tout le texte)
  let pending: Partial<RuleDef> = {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  function typing(patch: Partial<RuleDef>) {
    pending = { ...pending, ...patch };
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  }
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!Object.keys(pending).length) return;
    const p = pending;
    pending = {};
    set(p);
  }
  $effect(() => () => clearTimeout(timer));

  function save() {
    flush();
    if (!locked && !cantSave) a.saveEdit();
  }

  // Entrée dans un champ de la règle (hors listes et petits formulaires) : enregistrer
  function onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || t.tagName !== 'INPUT' || (t as HTMLInputElement).type !== 'text' || t.closest('form')) return;
    e.preventDefault();
    save();
  }

  // Une règle identique existe déjà (parmi les règles actives)
  const listKey = (s: string | undefined) =>
    (s ?? '')
      .split('\n')
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .sort()
      .join('\n');
  const same = (x: RuleDef, y: RuleDef) => {
    if (x.kind !== y.kind) return false;
    if (y.kind === 'lex') return true;
    if (y.kind === 'join') {
      const ws = (t: string | undefined) => joinWords(t).map((z) => z.toLowerCase()).sort().join(' ');
      return (!!ws(y.left) || !!listKey(y.list)) && ws(x.left) === ws(y.left) && ws(x.right) === ws(y.right) && (x.link ?? 'hyphen') === (y.link ?? 'hyphen') && listKey(x.list) === listKey(y.list);
    }
    if (y.kind === 'list') return !!listKey(y.list) && listKey(x.list) === listKey(y.list) && (x.cs === 'exact') === (y.cs === 'exact');
    return (
      !!y.from &&
      x.from === y.from &&
      (x.to ?? '') === (y.to ?? '') &&
      (x.pos ?? 'any') === (y.pos ?? 'any') &&
      (x.pos === 'word' || ((x.before ?? 'any') === (y.before ?? 'any') && (x.after ?? 'any') === (y.after ?? 'any'))) &&
      (x.cs === 'exact') === (y.cs === 'exact')
    );
  };
  const dup = $derived.by(() => {
    void a.rev;
    if (locked) return null;
    const x = ed.saved.find((x) => x.id !== ed.id && !x.off && same(x, r));
    if (!x) return null;
    // numéro tel qu'il paraît dans la liste de gauche
    const n = (a.engine?.ruleDefs.findIndex((y) => y.id === x.id) ?? -1) + 1;
    return { id: x.id, n, label: x.name || autoLabel(x) };
  });
  function openDup(id: string) {
    a.closeEdit();
    a.openEdit(id);
  }

  let newExc = $state('');
  let newExA = $state('');
  let newExB = $state('');
  let newCex = $state('');

  function addExc() {
    const x = newExc.trim();
    if (!x) return;
    set({ exc: [...new Set([...(r.exc ?? []), x])] });
    newExc = '';
  }
  function addEx() {
    if (!newExA.trim() || !newExB.trim()) return;
    set({ ex: [...(r.ex ?? []), { a: newExA.trim(), b: newExB.trim() }] });
    newExA = newExB = '';
  }
  function addCex() {
    if (!newCex.trim()) return;
    set({ cex: [...(r.cex ?? []), newCex.trim()] });
    newCex = '';
  }

  // Options repliées : seules celles qui sont réglées sont nommées dans le titre
  const optSummary = $derived.by(() => {
    const o: string[] = [];
    if (r.kind === 'sub' && r.pos && r.pos !== 'any') o.push(POS.find((p) => p.v === r.pos)!.label.toLowerCase());
    if (r.kind === 'sub' && r.pos !== 'word' && ((r.before && r.before !== 'any') || (r.after && r.after !== 'any'))) o.push('entourage');
    if (r.kind !== 'lex' && r.kind !== 'join' && r.cs === 'exact') o.push('casse respectée');
    const nx = (r.exc ?? []).length;
    if (nx) o.push(nx + (nx > 1 ? ' exceptions' : ' exception'));
    const nv = (r.ex ?? []).length + (r.cex ?? []).length;
    if (nv) o.push(nv + (nv > 1 ? ' vérifications' : ' vérification'));
    return o;
  });
  // ouvertes d'emblée si la règle en utilise déjà (l'éditeur est recréé pour chaque règle)
  let optsOpen = $state(untrack(() => optSummary.length > 0));

  const title = $derived(ed.isNew ? 'Nouvelle règle' : locked ? 'Règle de profil' : 'Modifier la règle');
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section aria-label="Éditeur de règle" class="ed" onkeydown={onKey}>
  <div class="top">
    <h2 class="h2">{title}</h2>
    <button type="button" class="btn-ghost icon-btn" aria-label="Fermer l'éditeur" onclick={() => a.closeEdit()}><Icon name="close" /></button>
  </div>

  {#if locked}
    <p class="note">Cette règle appartient au profil « {a.profileName(r.prof)} ». Elle est verrouillée pour que le profil reste le même d'un texte à l'autre.</p>
    <p class="serif big">{r.name || autoLabel(r)}</p>
    <p class="note">{a.profileName(r.prof)}{r.cat ? ' · ' + r.cat : ''}</p>
    <div class="btns">
      <button type="button" class="btn" onclick={() => a.copyToText()}>Copier dans ce texte pour la modifier</button>
      <button type="button" class="btn-ghost" onclick={() => a.toggleOff()}>{r.off ? 'Réactiver dans ce texte' : 'Désactiver dans ce texte'}</button>
    </div>
    {#if r.off}<p class="note">Désactivée dans ce texte : elle ne propose plus rien. Les mots déjà traités gardent leur forme.</p>{/if}
  {:else}
    <div role="group" aria-label="Type de règle" class="segs">
      <button type="button" class="seg" aria-pressed={r.kind === 'sub'} onclick={() => set({ kind: 'sub' })}>Remplacement</button>
      <button type="button" class="seg" aria-pressed={r.kind === 'list'} onclick={() => set({ kind: 'list' })}>Liste</button>
      <button type="button" class="seg" aria-pressed={r.kind === 'lex'} onclick={() => set({ kind: 'lex' })}>Lexique</button>
      <button type="button" class="seg" aria-pressed={r.kind === 'join'} onclick={() => set({ kind: 'join' })}>Jonction</button>
    </div>

    {#if r.kind === 'sub'}
      <div class="two">
        <label class="lab">Remplacer<input class="field field-serif" type="text" value={r.from ?? ''} oninput={(e) => typing({ from: val(e) })} onchange={flush} placeholder="ſ" /></label>
        <label class="lab">par<input class="field field-serif" type="text" value={r.to ?? ''} oninput={(e) => typing({ to: val(e) })} onchange={flush} placeholder="s" /></label>
      </div>
      <p class="note">Plusieurs formes possibles : séparez-les par « / » (à / a).</p>
      {#if dup}<p class="note warn">Existe déjà : <button type="button" class="btn-link" onclick={() => openDup(dup.id)}>règle {dup.n}, « {dup.label} »</button></p>{/if}
    {:else if r.kind === 'list'}
      <label class="lab">Une forme par ligne : ancienne = moderne. Variantes séparées par « / ».
        <textarea class="field field-serif" rows="5" value={r.list ?? ''} oninput={(e) => typing({ list: val(e) })} onchange={flush} placeholder="meſme = même"></textarea>
      </label>
      {#if dup}<p class="note warn">Existe déjà : <button type="button" class="btn-link" onclick={() => openDup(dup.id)}>règle {dup.n}, « {dup.label} »</button></p>{/if}
      <label class="chk"><input type="checkbox" checked={r.final !== false} onchange={(e) => set({ final: (e.target as HTMLInputElement).checked ? undefined : false })} /><span>Formes définitives : les règles placées après ne modifient plus les mots de cette liste.</span></label>
    {:else if r.kind === 'join'}
      <div class="two">
        <label class="lab">Premiers mots<input class="field field-serif" type="text" value={r.left ?? ''} oninput={(e) => typing({ left: val(e) })} onchange={flush} placeholder="celui celle ceux celles" /></label>
        <label class="lab">Seconds mots<input class="field field-serif" type="text" value={r.right ?? ''} oninput={(e) => typing({ right: val(e) })} onchange={flush} placeholder="ci là" /></label>
      </div>
      <div role="group" aria-label="Ce qui lie les deux mots" class="segs">
        {#each LINKS as o (o.v)}
          <button type="button" class="seg" aria-pressed={(r.link ?? 'hyphen') === o.v} onclick={() => set({ link: o.v === 'hyphen' ? undefined : o.v })}>{o.label}</button>
        {/each}
      </div>
      <p class="note">Deux mots voisins, l'un pris dans chaque liste, sont joints : celle ci, celle-cy une fois modernisé, donnent celle-ci. Les accents ne comptent pas pour reconnaître un mot ; c'est la graphie écrite ici qui est retenue (la → là).</p>
      <label class="lab">Paires particulières (facultatif) : deux mots = forme jointe. Variantes séparées par « / ».
        <textarea class="field field-serif" rows="3" value={r.list ?? ''} oninput={(e) => typing({ list: val(e) })} onchange={flush} placeholder="long temps = longtemps"></textarea>
      </label>
      {#if dup}<p class="note warn">Existe déjà : <button type="button" class="btn-link" onclick={() => openDup(dup.id)}>règle {dup.n}, « {dup.label} »</button></p>{/if}
    {:else}
      <p class="note">Un mot qui ne diffère d'une forme moderne que par ses accents reçoit cette forme (« premiere » → « première »). Un mot qui existe tel quel n'est jamais modifié.</p>
      {#if dup}<p class="note warn">Existe déjà : <button type="button" class="btn-link" onclick={() => openDup(dup.id)}>règle {dup.n}, « {dup.label} »</button></p>{/if}
      <p class="note">{a.lexiconName ? 'Lexique : ' + a.lexiconName + ' (' + a.lexicon.size.toLocaleString('fr-FR') + ' formes).' : 'Aucun lexique chargé : voir l’onglet Profils, à gauche.'}</p>
    {/if}

    {#if hasVariants}
      <div class="kicker">Plusieurs formes possibles</div>
      <div role="group" aria-label="Choix entre les variantes" class="segs">
        <button type="button" class="seg" aria-pressed={r.choice !== 'each'} onclick={() => set({ choice: undefined })}>Première par défaut</button>
        <button type="button" class="seg" aria-pressed={r.choice === 'each'} onclick={() => set({ choice: 'each' })}>Choisir à chaque fois</button>
      </div>
      <p class="note">{r.choice === 'each' ? 'Chaque mot attend votre choix avant d’être appliqué.' : 'La première forme est proposée ; vous pouvez en choisir une autre mot par mot.'}</p>
    {/if}

  {/if}

  <div class="kicker">Effet sur le texte</div>
  {#if !live || !live.items.length}
    <p class="note">Aucun mot touché pour l'instant.</p>
  {:else}
    <p class="note"><strong>{live.items.length.toLocaleString('fr-FR')}</strong> changement(s) sur <strong>{groups.length.toLocaleString('fr-FR')}</strong> forme(s), surlignés dans le texte. Excluez les formes à ne pas toucher.</p>
    <div class="groups">
      {#each groups.slice(0, groupsShown) as g (g.orig + g.after)}
        <div class="grp">
          <span class="serif">{g.orig} → <strong>{g.after}</strong> <span class="n">×{g.n}</span></span>
          {#if !locked && r.kind !== 'join'}<button type="button" class="btn-link" aria-label={'Exclure ' + g.orig} onclick={() => set({ exc: [...new Set([...(r.exc ?? []), g.orig])] })}>Exclure</button>{/if}
        </div>
      {/each}
      {#if groups.length > groupsShown}<button type="button" class="btn-link" onclick={() => (groupsShown += 30)}>Voir plus de formes ({groups.length - groupsShown})</button>{/if}
    </div>
  {/if}
  {#if live?.waiting}<p class="note">{live.waiting} mot(s) concerné(s) une fois appliquées les règles placées plus haut.</p>{/if}
  {#if live?.fixed}<p class="note">{live.fixed} mot(s) fixé(s) par une liste de formes définitives placée plus haut.</p>{/if}
  {#if live?.skipped}<p class="note">{live.skipped} mot(s) corrigé(s) à la main : non touchés.</p>{/if}

  {#if a.editImpact.length}
    <p class="note warn">Mots déjà traités dont la forme change avec cette version de la règle (ou ce déplacement) : enregistrer valide ces changements.</p>
    {#each a.editImpact.slice(0, 8) as o (o.orig + o.was + o.now)}
      <div class="grp serif">{o.orig} : <span class="muted">{o.was}</span> → <strong>{o.now}</strong> <span class="n">×{o.n}</span></div>
    {/each}
    {#if a.editImpact.length > 8}<p class="note">… et {a.editImpact.length - 8} autre(s) forme(s).</p>{/if}
  {/if}

  <details class="opts" bind:open={optsOpen}>
    <summary>Options{#if optSummary.length}<span class="note"> · {optSummary.join(' · ')}</span>{/if}</summary>
    <div class="optbody">
    {#if !locked}
    {#if r.kind === 'sub'}
    <div class="kicker">Position dans le mot</div>
    <div role="group" aria-label="Position dans le mot" class="segs">
      {#each POS as o (o.v)}
        <button type="button" class="seg" aria-pressed={(r.pos ?? 'any') === o.v} onclick={() => set({ pos: o.v })}>{o.label}</button>
      {/each}
    </div>
    {#if r.pos === 'word'}
      <p class="note">Le mot entier est remplacé : l'entourage ne compte pas.</p>
    {:else}
      <div class="two">
        <label class="lab">Précédé de
          <select class="field" value={r.before ?? 'any'} onchange={(e) => set({ before: val(e) as Context })}>
            <option value="any">Peu importe</option><option value="v">Une voyelle</option><option value="c">Une consonne</option>
          </select>
        </label>
        <label class="lab">Suivi de
          <select class="field" value={r.after ?? 'any'} onchange={(e) => set({ after: val(e) as Context })}>
            <option value="any">Peu importe</option><option value="v">Une voyelle</option><option value="c">Une consonne</option>
          </select>
        </label>
      </div>
    {/if}
    {/if}
    {#if r.kind !== 'lex' && r.kind !== 'join'}
      <div class="kicker">Majuscules et minuscules</div>
      <div role="group" aria-label="Casse" class="segs">
        <button type="button" class="seg" aria-pressed={r.cs !== 'exact'} onclick={() => set({ cs: undefined })}>Indifférentes</button>
        <button type="button" class="seg" aria-pressed={r.cs === 'exact'} onclick={() => set({ cs: 'exact' })}>Respecter la casse</button>
      </div>
      <p class="note">{r.cs === 'exact' ? 'Seule la forme écrite exactement ainsi est touchée ; le remplacement est écrit tel quel.' : 'La règle trouve aussi les majuscules ; la casse du mot est gardée (Eſt → Est).'}</p>
    {/if}

    <div class="two">
      <label class="lab">Catégorie
        <select class="field" value={r.cat ?? 'Graphie'} onchange={(e) => set({ cat: val(e) })}>
          {#each CATS as c (c)}<option value={c}>{c}</option>{/each}
        </select>
      </label>
      <label class="lab">Nom (facultatif)<input class="field" type="text" value={r.name ?? ''} oninput={(e) => typing({ name: val(e) || undefined })} onchange={flush} placeholder={autoLabel(r)} /></label>
    </div>
    {/if}

  <div class="kicker">Ordre d'application</div>
  <div class="btns">
    <button type="button" class="btn" disabled={idx <= 0} onclick={() => a.moveEdit(-1)}><Icon name="up" size={14} />Plus tôt</button>
    <button type="button" class="btn" disabled={idx < 0 || idx >= nRules - 1} onclick={() => a.moveEdit(1)}><Icon name="down" size={14} />Plus tard</button>
  </div>
  <p class="note">Position {idx + 1} sur {nRules}. Les règles s'appliquent dans l'ordre de la liste.</p>
  <div class="kicker">Exceptions</div>
  {#if !(r.exc ?? []).length}
    <p class="note">Aucune exception.</p>
  {:else}
    <div class="chips">
      {#each r.exc ?? [] as x (x)}
        <span class="chip serif">{x}{#if !locked}<button type="button" class="x" aria-label={'Retirer l’exception ' + x} onclick={() => set({ exc: (r.exc ?? []).filter((y) => y !== x) })}><Icon name="close" size={12} /></button>{/if}</span>
      {/each}
    </div>
  {/if}
  {#if !locked}
    <form class="add" onsubmit={(e) => { e.preventDefault(); addExc(); }}>
      <input class="field field-serif" type="text" aria-label="Nouvelle exception" bind:value={newExc} placeholder="forme à ne jamais toucher" />
      <button type="submit" class="btn">Ajouter</button>
    </form>
  {/if}

  <div class="kicker">Vérifications</div>
  <p class="note">Contrôlées à chaque modification de la règle.</p>
  {#each check.ex as x, i (i)}
    <div class="grp">
      <span><span class="serif">{x.a} → {x.b}</span> <span class={x.ok ? 'ok' : 'bad'}>{x.ok ? '✓' : '✗ donne ' + x.got}</span></span>
      {#if !locked}<button type="button" class="x" aria-label={'Retirer l’exemple ' + x.a} onclick={() => set({ ex: (r.ex ?? []).filter((_, j) => j !== i) })}><Icon name="close" size={12} /></button>{/if}
    </div>
  {/each}
  {#each check.cex as x, i (i)}
    <div class="grp">
      <span><span class="serif">{x.w}</span> <span class="muted">ne doit pas changer ·</span> <span class={x.ok ? 'ok' : 'bad'}>{x.ok ? '✓' : '✗ donne ' + x.got}</span></span>
      {#if !locked}<button type="button" class="x" aria-label={'Retirer le contre-exemple ' + x.w} onclick={() => set({ cex: (r.cex ?? []).filter((_, j) => j !== i) })}><Icon name="close" size={12} /></button>{/if}
    </div>
  {/each}
  {#if !locked}
    <form class="add" onsubmit={(e) => { e.preventDefault(); addEx(); }}>
      <input class="field field-serif" type="text" aria-label="Exemple : forme ancienne" bind:value={newExA} placeholder="auoir" />
      <input class="field field-serif" type="text" aria-label="Exemple : forme attendue" bind:value={newExB} placeholder="avoir" />
      <button type="submit" class="btn">Exemple</button>
    </form>
    <form class="add" onsubmit={(e) => { e.preventDefault(); addCex(); }}>
      <input class="field field-serif" type="text" aria-label="Contre-exemple" bind:value={newCex} placeholder="forme qui doit rester telle quelle" />
      <button type="submit" class="btn">Contre-exemple</button>
    </form>
  {/if}
  {#if check.bad}<p class="note bad">{check.bad} vérification(s) en échec : la règle ne fait pas ce que ses exemples annoncent.</p>{/if}

    </div>
  </details>

  {#if applied}<p class="note">Déjà appliquée à {applied.toLocaleString('fr-FR')} mot(s).</p>{/if}
  <div class="btns save">
    {#if !locked}<button type="button" class="btn-primary" disabled={cantSave} onclick={save}>{ed.isNew ? 'Créer la règle' : 'Enregistrer'}</button>{/if}
    {#if locked && !r.off}<button type="button" class="btn-primary" onclick={() => a.saveEdit()}>Voir l'aperçu</button>{/if}
    <button type="button" class="btn" onclick={() => a.closeEdit()}>{locked ? 'Fermer' : 'Annuler'}</button>
    {#if !locked && (ed.isNew || !applied)}<button type="button" class="btn-ghost btn-danger" onclick={() => a.deleteEdit()}>Supprimer</button>{/if}
  </div>
  {#if !locked}<p class="note">Enregistrer (ou Entrée) ne modifie pas le texte : l'aperçu s'ouvre ensuite pour vérifier les changements avant de les appliquer.</p>{/if}
</section>

<style>
  .ed { display: flex; flex-direction: column; gap: 8px; }
  .top { display: flex; justify-content: space-between; align-items: center; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .kicker { margin: 10px 0 0; }
  .big { font-size: 19px; margin: 0; }
  .btns { display: flex; flex-wrap: wrap; gap: 8px; }
  .chk { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; color: var(--ink-2); }
  .chk input { margin-top: 3px; accent-color: var(--blue); }
  .groups { display: flex; flex-direction: column; max-height: 260px; overflow-y: auto; }
  .grp { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 3px 0; border-bottom: 1px solid var(--line-2); font-size: 13px; }
  .grp .serif, .grp.serif { font-size: 16px; }
  .n { font-family: var(--sans); font-size: 12px; color: var(--muted); }
  .muted { color: var(--muted); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px 2px 8px; border: 1px solid var(--line); border-radius: 12px; font-size: 15px; }
  .x { border: 0; background: transparent; color: var(--muted); padding: 2px; display: inline-flex; border-radius: 4px; }
  .x:hover { background: var(--seg); color: var(--ink); }
  .add { display: flex; gap: 6px; }
  .save { margin-top: 12px; }
  .opts { margin-top: 12px; border-top: 1px solid var(--line-2); padding-top: 8px; }
  .opts summary { cursor: pointer; font-size: 13px; font-weight: 600; color: var(--ink-2); min-height: 32px; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .opts summary .note { font-weight: 400; }
  .optbody { display: flex; flex-direction: column; gap: 8px; padding-bottom: 4px; }
</style>
