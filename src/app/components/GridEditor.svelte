<script lang="ts">
  import { untrack } from 'svelte';
  import { GRID_ROWS, gridRule, gridWord, type GridDef, type GridKey, type GridKind, type GridRow, type Paradigms, type RuleDef } from '../../engine';
  import { fetchParadigms } from '../paradigm-data';

  let { grid, oninput, onchange, onlines }: { grid?: GridDef; oninput: (p: Partial<RuleDef>) => void; onchange: () => void; onlines: () => void } = $props();

  // copie de travail : la règle ne suit qu'après un court repos
  let g = $state.raw<GridDef>(untrack(() => grid ?? { kind: 'adj', rows: {} }));
  let word = $state(untrack(() => (grid ? gridWord(grid) : '')));
  let msg = $state('');
  let busy = $state(false);
  const rows = $derived(GRID_ROWS[g.kind]);
  const started = $derived(rows.some(({ k }) => g.rows[k]?.old || g.rows[k]?.subj));

  function put(next: GridDef, now = false) {
    g = next;
    oninput(gridRule(next));
    if (now) onchange();
  }
  function cell(k: GridKey, f: keyof GridRow, e: Event) {
    put({ ...g, rows: { ...g.rows, [k]: { ...g.rows[k], [f]: (e.target as HTMLInputElement).value } } });
  }

  /** Remplit la colonne moderne ; les formes anciennes déjà saisies restent. */
  function withForms(kind: GridKind, forms: Partial<Record<GridKey, string>>): GridDef {
    const next: GridDef = { ...g, kind, rows: { ...g.rows } };
    for (const { k } of GRID_ROWS[kind]) next.rows[k] = { ...g.rows[k], mod: forms[k] ?? '' };
    return next;
  }

  async function fill(kind: GridKind = g.kind, strict = false) {
    const w = word.trim();
    if (!w || busy) return;
    busy = true;
    msg = '';
    let data: Paradigms;
    try {
      data = await fetchParadigms();
    } catch {
      msg = 'Formes modernes non chargées : les écrire à la main.';
      return;
    } finally {
      busy = false;
    }
    const p = data.find(w, kind, strict);
    if (p) put(withForms(p.kind, p.forms), true);
    else if (!strict) msg = '« ' + w + ' » absent du lexique : écrire ses formes à la main.';
  }

  function setKind(kind: GridKind) {
    if (kind === g.kind) return;
    put({ ...g, kind }, true);
    if (!GRID_ROWS[kind].some(({ k }) => g.rows[k]?.mod)) void fill(kind, true);
  }
</script>

<form class="fill" onsubmit={(e) => { e.preventDefault(); void fill(); }}>
  <input class="field field-serif" type="text" aria-label="Mot moderne" bind:value={word} placeholder="mot moderne : bon" />
  <button type="submit" class="btn" disabled={busy || !word.trim()}>Remplir</button>
</form>
{#if msg}<p class="note warn" role="status">{msg}</p>{/if}

<table class="grid">
  <thead>
    <tr>
      <td></td>
      {#if g.cases}<th scope="col">Cas sujet</th><th scope="col">Cas régime</th>{:else}<th scope="col">Ancien</th>{/if}
      <th scope="col">Moderne</th>
    </tr>
  </thead>
  <tbody>
    {#each rows as { k, label } (k)}
      <tr>
        <th scope="row">{label}</th>
        {#if g.cases}<td><input class="field field-serif" type="text" aria-label={label + ', cas sujet'} value={g.rows[k]?.subj ?? ''} oninput={(e) => cell(k, 'subj', e)} {onchange} /></td>{/if}
        <td><input class="field field-serif" type="text" aria-label={label + (g.cases ? ', cas régime' : ', formes anciennes')} value={g.rows[k]?.old ?? ''} oninput={(e) => cell(k, 'old', e)} {onchange} /></td>
        <td><input class={['field field-serif mod', g.rows[k]?.mod && 'set']} type="text" aria-label={label + ', forme moderne'} value={g.rows[k]?.mod ?? ''} oninput={(e) => cell(k, 'mod', e)} {onchange} /></td>
      </tr>
    {/each}
  </tbody>
</table>
{#if !started}<p class="note">Plusieurs graphies par case, séparées par une espace.</p>{/if}
<div class="foot">
  <label class="chk"><input type="checkbox" checked={!!g.cases} onchange={(e) => put({ ...g, cases: (e.target as HTMLInputElement).checked || undefined }, true)} /><span>Cas sujet et régime</span></label>
  <button type="button" class="btn-link" onclick={() => setKind(g.kind === 'adj' ? 'nom' : 'adj')}>{g.kind === 'adj' ? 'Nombre seul' : 'Genre et nombre'}</button>
  <button type="button" class="btn-link" onclick={onlines}>En lignes</button>
</div>

<style>
  .fill { display: flex; gap: 6px; }
  .grid { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .grid th { font-size: 12px; font-weight: 500; color: var(--muted); text-align: left; padding: 2px; }
  .grid td { padding: 2px; }
  .grid tr > :first-child { width: 72px; padding-left: 0; }
  .grid .field { padding: 0 6px; font-size: 16px; }
  /* remplie : du texte, qui reste modifiable */
  .grid .mod.set:not(:hover, :focus) { border-color: transparent; background: transparent; }
  .foot { display: flex; align-items: center; gap: 12px; }
  .chk { display: flex; gap: 8px; align-items: center; margin-right: auto; font-size: 13px; color: var(--ink-2); }
  .chk input { accent-color: var(--blue); }
</style>
