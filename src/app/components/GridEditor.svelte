<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { GRID_ROWS, gridRule, gridWord, nearForms, textFormKeys, type GridDef, type GridKey, type GridKind, type GridRow, type Paradigms, type RuleDef } from '../../engine';
  import { contextOf } from '../../io';
  import { fetchParadigms } from '../paradigm-data';
  import { atelier as a } from '../state.svelte';

  let { grid, oninput, onchange, onlines }: { grid?: GridDef; oninput: (p: Partial<RuleDef>) => void; onchange: () => void; onlines: () => void } = $props();

  // copie de travail : la règle ne suit qu'après un court repos
  let g = $state.raw<GridDef>(untrack(() => grid ?? { kind: 'adj', rows: {} }));
  let word = $state(untrack(() => (grid ? gridWord(grid) : '')));
  let msg = $state('');
  let busy = $state(false);
  const rows = $derived(GRID_ROWS[g.kind]);
  const started = $derived(rows.some(({ k }) => g.rows[k]?.old || g.rows[k]?.subj));

  // ------------------------------------------------------------ formes du texte
  const words = (s: string | undefined) => (s ?? '').split(/[\s,;=/]+/).filter(Boolean);
  const mods = $derived(rows.map(({ k }) => (g.rows[k]?.mod ?? '').split('/').map((x) => x.trim()).filter(Boolean)));
  const modKey = $derived(mods.flat().join(' '));
  /** Formes du texte proches de ce mot ; recalculées seulement si une forme moderne change. */
  const near = $derived(modKey && a.doc ? nearForms(textFormKeys(a.doc), modKey.split(' '), a.lexicon) : []);
  /** Case en cours : c'est là que va la forme choisie. */
  let at = $state.raw<{ k: GridKey; f: 'old' | 'subj' } | null>(null);
  let more = $state(false);
  let table: HTMLTableElement;

  const hints = $derived.by(() => {
    const i = at ? rows.findIndex((r) => r.k === at!.k) : -1;
    if (!at || i < 0 || (at.f === 'subj' && !g.cases) || !mods[i].length) return [];
    const colsOf = (r: number) => mods[r].map((_, j) => mods.slice(0, r).flat().length + j);
    // au masculin, le cas sujet ressemble à l'autre nombre : li bons (sing.), li bon (plur.)
    const cols = at.f === 'subj' && !at.k.startsWith('f') ? [...colsOf(i), ...colsOf(i ^ 1)] : colsOf(i);
    const here = new Set(words(g.rows[at.k]?.[at.f]).map((x) => x.toLowerCase()));
    // sans les cas, la forme moderne elle-même n'apprend rien
    if (!g.cases) for (const m of mods[i]) here.add(m.toLowerCase());
    const placed = new Set(rows.flatMap(({ k }) => [...words(g.rows[k]?.old), ...(g.cases ? words(g.rows[k]?.subj) : [])]).map((x) => x.toLowerCase()));
    return near
      .map((x) => ({ ...x, gap: Math.min(...cols.map((c) => x.gaps[c])), placed: placed.has(x.form) }))
      .filter((x) => x.gap < Infinity && !here.has(x.form))
      .sort((x, y) => +x.placed - +y.placed || x.gap - y.gap || y.n - x.n);
  });
  const LIMIT = 6;

  function add(form: string) {
    if (!at) return;
    const { k, f } = at;
    put({ ...g, rows: { ...g.rows, [k]: { ...g.rows[k], [f]: [...words(g.rows[k]?.[f]), form].join(' ') } } }, true);
  }
  function focusCell(k: GridKey, f: 'old' | 'subj') {
    if (at?.k !== k || at.f !== f) more = false;
    at = { k, f };
  }

  function put(next: GridDef, now = false) {
    g = next;
    oninput(gridRule(next));
    if (now) onchange();
  }
  function cell(k: GridKey, f: keyof GridRow, e: Event) {
    put({ ...g, rows: { ...g.rows, [k]: { ...g.rows[k], [f]: (e.target as HTMLInputElement).value } } });
  }

  /** Remplit la colonne moderne. Les formes anciennes déjà saisies restent, sauf si on passe à un autre mot. */
  function withForms(kind: GridKind, forms: Partial<Record<GridKey, string>>): GridDef {
    const was = gridWord(g);
    const other = !!was && !Object.values(forms).includes(was);
    const next: GridDef = { ...g, kind, rows: other ? {} : { ...g.rows } };
    for (const { k } of GRID_ROWS[kind]) next.rows[k] = { ...next.rows[k], mod: forms[k] ?? '' };
    return next;
  }

  async function fill(want?: GridKind, strict = false) {
    const w = word.trim();
    // un autre mot : genre et nombre d'abord, le nombre seul s'il n'est que nom
    const kind = want ?? (mods.flat().includes(w) ? g.kind : 'adj');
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
    if (p) {
      put(withForms(p.kind, p.forms), true);
      await tick();
      if (!strict) table.querySelector('input')?.focus();
    }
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

<table class="grid" bind:this={table}>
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
        {#if g.cases}<td><input class="field field-serif" type="text" aria-label={label + ', cas sujet'} value={g.rows[k]?.subj ?? ''} onfocus={() => focusCell(k, 'subj')} oninput={(e) => cell(k, 'subj', e)} {onchange} /></td>{/if}
        <td><input class="field field-serif" type="text" aria-label={label + (g.cases ? ', cas régime' : ', formes anciennes')} value={g.rows[k]?.old ?? ''} onfocus={() => focusCell(k, 'old')} oninput={(e) => cell(k, 'old', e)} {onchange} /></td>
        <td><input class={['field field-serif mod', g.rows[k]?.mod && 'set']} type="text" aria-label={label + ', forme moderne'} value={g.rows[k]?.mod ?? ''} oninput={(e) => cell(k, 'mod', e)} {onchange} /></td>
      </tr>
    {/each}
  </tbody>
</table>
{#if hints.length}
  <div class="hints" role="group" aria-label="Formes proches dans le texte">
    <span class="note">Dans le texte :</span>
    {#each more ? hints : hints.slice(0, LIMIT) as h (h.form)}
      <!-- le champ garde le curseur : on peut placer plusieurs formes de suite -->
      <button type="button" class={['hint serif', h.placed && 'placed']} title={contextOf(a.engine!, h.w)} aria-label={'Ajouter ' + h.form} onmousedown={(e) => e.preventDefault()} onclick={() => add(h.form)}>{h.form} <span>×{h.n}</span></button>
    {/each}
    {#if hints.length > LIMIT && !more}<button type="button" class="btn-link" onmousedown={(e) => e.preventDefault()} onclick={() => (more = true)}>Plus</button>{/if}
  </div>
{:else if !started}<p class="note">Plusieurs graphies par case, séparées par une espace.</p>{/if}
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
  .hints { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; }
  .hints .note { margin: 0; }
  .hint { padding: 1px 8px; border: 1px solid var(--line); border-radius: 12px; background: #fff; font-size: 16px; }
  .hint:hover { background: var(--hover); }
  .hint span { font-family: var(--sans); font-size: 12px; color: var(--muted); }
  .hint.placed { color: var(--muted); }
  /* remplie : du texte, qui reste modifiable */
  .grid .mod.set:not(:hover, :focus) { border-color: transparent; background: transparent; }
  .foot { display: flex; align-items: center; gap: 12px; }
  .chk { display: flex; gap: 8px; align-items: center; margin-right: auto; font-size: 13px; color: var(--ink-2); }
  .chk input { accent-color: var(--blue); }
</style>
