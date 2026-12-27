<script lang="ts">
  import { tick } from 'svelte';
  import { count, fmt } from '../format';
  import { atelier as a } from '../state.svelte';
  import { ALL_RULES, keepCase, type RestForm } from '../../engine';
  import { contextParts } from '../../io';

  // Mots à vérifier (inconnus du lexique, ou peut-être anciens) : on les prend un à un, la ligne suivante s'ouvre d'elle-même.
  const PAGE = 100;
  type Kind = 'todo' | 'old' | 'names' | 'waiting';
  const TITLES: Record<Kind, string> = { todo: 'Non reconnus', old: 'Peut-être anciens', names: 'Avec une majuscule', waiting: 'Une règle les change encore' };
  const KINDS: Kind[] = ['todo', 'old', 'names', 'waiting'];
  let shown = $state<Record<Kind, number>>({ todo: PAGE, old: PAGE, names: PAGE, waiting: PAGE });
  let keptShown = $state(PAGE);
  let occShown = $state(30);

  let open = $state<{ kind: Kind; key: string } | null>(null);
  let draft = $state('');
  let off = $state.raw(new Set<number>());
  let last = $state.raw<{ text: string; undo: () => void } | null>(null);
  let input: HTMLInputElement | undefined = $state();

  const cur = $derived(open ? a.rest[open.kind].find((r) => r.key === open!.key) : undefined);
  const words = $derived(cur ? cur.words.filter((w) => !off.has(w)) : []);
  const same = $derived(!!cur && draft.trim() === cur.form);
  const total = $derived([...a.rest.todo, ...a.rest.names, ...a.rest.old, ...a.rest.waiting].reduce((n, r) => n + r.words.length, 0));

  async function show(kind: Kind, r: RestForm | undefined) {
    off = new Set();
    occShown = 30;
    open = r ? { kind, key: r.key } : null;
    if (!r) return;
    draft = r.form;
    const i = a.rest[kind].indexOf(r);
    if (i >= shown[kind]) shown[kind] = i + PAGE;
    a.look(r.words[0]);
    await tick();
    input?.focus({ preventScroll: true });
    input?.select();
    input?.closest('.line')?.scrollIntoView({ block: 'nearest' });
  }

  function toggle(kind: Kind, r: RestForm) {
    if (open?.kind === kind && open.key === r.key) open = null;
    else void show(kind, r);
  }

  /** Après une décision : la même ligne s'il y reste des mots, sinon celle qui a pris sa place. */
  function next(kind: Kind, key: string, i: number) {
    const list = a.rest[kind];
    void show(kind, list.find((r) => r.key === key) ?? list[Math.min(i, list.length - 1)]);
  }

  function decide(text = draft) {
    if (!cur || !open) return;
    const { kind, key } = open;
    const i = a.rest[kind].indexOf(cur);
    const { form } = cur;
    const t = text.trim();
    if (!t) return;
    if (t === form) {
      a.keepForms([key], true);
      last = { text: '« ' + form + ' » gardé', undo: () => a.keepForms([key], false) };
    } else {
      const id = a.correctRest(words, t);
      if (id === null) return;
      last = { text: '« ' + form + ' » → « ' + t + ' »', undo: () => a.undo(id) };
    }
    next(kind, key, i);
  }

  function skip() {
    if (!cur || !open) return;
    const list = a.rest[open.kind];
    void show(open.kind, list[(list.indexOf(cur) + 1) % list.length]);
  }

  function keepNames() {
    const keys = a.rest.names.map((r) => r.key);
    a.keepForms(keys, true);
    if (open?.kind === 'names') open = null;
    last = { text: count(keys.length, 'mot gardé', 'mots gardés'), undo: () => a.keepForms(keys, false) };
  }

  function check(w: number, on: boolean) {
    const s = new Set(off);
    if (on) s.delete(w);
    else s.add(w);
    off = s;
  }
</script>

{#snippet context(w: number)}
  {const c = $derived(contextParts(a.engine!, w, 6))}
  <button type="button" class="ctx" title="Voir dans le texte" onclick={() => a.look(w)}><span class="muted small">{a.labels[a.doc!.wordBlock[w]]}</span> <span class="serif">…{c.left}<strong>{a.engine!.form(w)}</strong>{c.right}…</span></button>
{/snippet}

<div class="unknown">
  <div class="note top">{a.scopeName(a.scope)} · {count(a.rest.n, 'forme')} à vérifier, {count(total, 'occurrence')}</div>
  {#if last}
    <div class="note" role="status">{last.text} · <button type="button" class="btn-link" onclick={() => { last?.undo(); last = null; }}>Annuler</button></div>
  {/if}
  {#if !a.lexicon.size}
    <p class="note">{a.lexiconStatus === 'chargement' ? 'Chargement du lexique…' : 'Aucun lexique chargé.'}</p>
  {:else if !a.rest.n}
    <p class="note">Plus aucun mot à vérifier.</p>
  {/if}

  {#each KINDS as kind (kind)}
    {const list = $derived(a.rest[kind])}
    {#if list.length}
      <section class="sec" aria-label={TITLES[kind]}>
        <div class="sh">
          <h3>{TITLES[kind]} <span class="n">{fmt(list.length)}</span></h3>
          {#if kind === 'names'}<button type="button" class="btn-link" title="Noms propres : les garder tous tels quels" onclick={keepNames}>Tout garder</button>{/if}
          {#if kind === 'waiting'}<button type="button" class="btn-link" onclick={() => a.openPreview(ALL_RULES)}>Vérifier les changements</button>{/if}
        </div>
        {#each list.slice(0, shown[kind]) as r (r.key)}
          {const isOpen = $derived(open?.kind === kind && open.key === r.key)}
          <div class={['line', { on: isOpen }]}>
            <button type="button" class="head serif" aria-expanded={isOpen} onclick={() => toggle(kind, r)}>
              <span><strong>{r.form}</strong>{#if r.orig !== r.form}{' '}<span class="muted o">{r.orig}</span>{/if}</span><span class="n">{r.words.length > 1 ? '×' + fmt(r.words.length) : ''}</span>
            </button>
            {#if isOpen}
              {#each r.words.slice(0, occShown) as w (w)}
                <div class="occ">
                  {#if r.words.length > 1}<input type="checkbox" checked={!off.has(w)} onchange={(e) => check(w, (e.target as HTMLInputElement).checked)} aria-label="Corriger cette occurrence" />{/if}
                  {@render context(w)}
                </div>
              {/each}
              {#if r.words.length > occShown}<button type="button" class="btn-link" onclick={() => (occShown += PAGE)}>Afficher la suite ({fmt(r.words.length - occShown)})</button>{/if}
              <form class="man" onsubmit={(e) => { e.preventDefault(); decide(); }}>
                <input class="field field-serif" type="text" aria-label={'Nouvelle forme de ' + r.form} autocomplete="off" spellcheck="false" bind:this={input} bind:value={draft} />
                <button type="submit" class="btn-primary" disabled={!draft.trim() || (!same && !words.length)}>{same ? 'Garder' : words.length > 1 ? 'Corriger (' + fmt(words.length) + ')' : 'Corriger'}</button>
                <button type="button" class="btn-ghost" onclick={skip}>Passer</button>
              </form>
              {const near = $derived([...new Set([...(r.old ?? []), ...a.lexicon.variants(r.form)])])}
              {#if near.length}
                <div class="btns">
                  {#each near as v (v)}<button type="button" class="btn serif" onclick={() => { draft = keepCase(r.form, v); input?.focus(); }}>{keepCase(r.form, v)}</button>{/each}
                </div>
              {/if}
            {:else}{@render context(r.words[0])}{/if}
          </div>
        {/each}
        {#if list.length > shown[kind]}<button type="button" class="btn-link" onclick={() => (shown[kind] += PAGE)}>Afficher la suite ({fmt(list.length - shown[kind])})</button>{/if}
      </section>
    {/if}
  {/each}

  {#if a.rest.kept.length}
    <details class="sec">
      <summary>Gardés tels quels <span class="n">{fmt(a.rest.kept.length)}</span></summary>
      {#each a.rest.kept.slice(0, keptShown) as r (r.key)}
        <div class="kept"><span class="serif">{r.form}</span><button type="button" class="btn-link" aria-label={'Remettre ' + r.form + ' dans la liste'} onclick={() => a.keepForms([r.key], false)}>Remettre</button></div>
      {/each}
      {#if a.rest.kept.length > keptShown}<button type="button" class="btn-link" onclick={() => (keptShown += PAGE)}>Afficher la suite ({fmt(a.rest.kept.length - keptShown)})</button>{/if}
    </details>
  {/if}
</div>

<style>
  .unknown { display: flex; flex-direction: column; gap: 6px; }
  .top { margin: 0; }
  .sec { margin-top: 8px; }
  .sh { display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 34px; margin: 0 -16px; padding: 0 16px; background: var(--seg); border-bottom: 1px solid var(--line); }
  h3, summary { margin: 0; font-size: 13px; font-weight: 600; }
  summary { min-height: 34px; line-height: 34px; }
  .n { font-family: var(--sans); font-size: 12px; font-weight: 400; color: var(--muted); }
  .line { margin: 0 -16px; padding: 4px 16px; border-bottom: 1px solid var(--line-2); }
  .line.on { background: var(--paper-2); padding-bottom: 12px; }
  .head { display: flex; width: 100%; justify-content: space-between; align-items: baseline; gap: 8px; min-height: 26px; padding: 0; border: 0; background: transparent; text-align: left; font-size: 16px; overflow-wrap: anywhere; }
  .o { font-size: 14px; }
  .occ { display: flex; gap: 8px; }
  .occ input { margin-top: 5px; }
  .ctx { display: block; min-height: 24px; border: 0; background: transparent; padding: 0; text-align: left; font-size: 14px; line-height: 1.4; color: var(--ink-2); }
  .ctx:hover .serif { text-decoration: underline; }
  .man { display: flex; gap: 6px; margin-top: 8px; }
  .btns { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .btns .serif { font-size: 16px; }
  .kept { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-top: 1px solid var(--line-2); font-size: 16px; }
  .muted { color: var(--muted); }
  .small { font-size: 12px; }
</style>
