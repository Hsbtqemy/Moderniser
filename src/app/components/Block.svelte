<script lang="ts">
  import { atelier as a } from '../state.svelte';
  import { modParts, origParts, pieces, type Part } from '../../io';

  let { b }: { b: number } = $props();

  type OrigSeg = { text: string; f: string; w?: number; changed?: boolean; call?: number };
  type ModSeg =
    | { t: 'sep'; text: string; f: string }
    | { t: 'call'; n: number }
    | { t: 'pend'; text: string; f: string; title: string }
    | { t: 'word'; w: number; parts: Part[]; kind: 'rule' | 'manual' | 'prop' | 'none'; aria: string; hit: boolean };

  const block = $derived(a.doc!.blocks[b]);
  const role = $derived(block.role === 'head' ? 'h' + (block.level ?? 1) : block.role);

  const segs = $derived.by(() => {
    void a.rev;
    const e = a.engine!;
    const pending = a.pending;
    const has = a.props.has;
    const hits = a.matchSet;
    const orig: OrigSeg[] = [];
    const mod: ModSeg[] = [];
    // jonction en attente (aperçu) : le second mot et ce qui le sépare du premier ne s'affichent plus à droite
    let skipTo = -1;
    for (const p of pieces(e, b)) {
      if (skipTo >= 0) {
        if (p.kind === 'sep') orig.push({ text: p.text, f: p.f });
        else if (p.kind === 'word') {
          for (const op of origParts(p.orig, p.fa)) orig.push({ text: op.text, f: op.f, w: p.w, changed: true });
          if ((p.w2 ?? p.w) >= skipTo) skipTo = -1;
        }
        if (p.kind !== 'call') continue;
      }
      if (p.kind === 'call') {
        orig.push({ text: '', f: '', call: p.n });
        mod.push({ t: 'call', n: p.n });
        continue;
      }
      if (p.kind === 'sep') {
        orig.push({ text: p.text, f: p.f });
        mod.push({ t: 'sep', text: p.text, f: p.f });
        continue;
      }
      const pv = pending.get(p.w);
      const changed = p.fin !== p.orig;
      for (const op of origParts(p.orig, p.fa)) orig.push({ text: op.text, f: op.f, w: p.w, changed: changed || !!pv });
      if (pv) {
        mod.push({ t: 'pend', text: pv.after, f: p.fa[0] ?? '', title: pv.title });
        if (pv.span !== undefined) skipTo = pv.span;
        continue;
      }
      const nProps = has[p.w] ? 1 : 0;
      const kind = p.manual ? 'manual' : changed ? 'rule' : a.showProps && nProps ? 'prop' : 'none';
      mod.push({
        t: 'word',
        w: p.w,
        parts: modParts(p.orig, p.fin, p.fa),
        kind,
        hit: hits.has(p.w),
        aria: (changed ? p.fin + ', original ' + p.orig : p.fin) + (p.w2 !== undefined ? ', mots joints' : '') + (nProps ? ', propositions disponibles' : '') + ' — ouvrir la fiche du mot',
      });
    }
    return { orig, mod };
  });

  // mot choisi, ou montré depuis la liste des mots non reconnus
  const chosen = $derived(a.sel ?? (a.tab === 'restes' && a.rightOpen && !a.side && !a.edit ? a.mark : null) ?? -1);
  const linked = $derived(a.hov?.w ?? chosen);
  const rv = $derived(a.review.get(b) ?? 'todo');

  const fcls = (f: string) => (f ? (f.includes('i') ? ' fi' : '') + (f.includes('b') ? ' fb' : '') + (f.includes('s') ? ' fs' : '') : '');

  function enter(w: number, ev: Event) {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    if (a.hov?.w !== w) a.hov = { w, x: r.left, y: r.bottom };
  }
  // un mot est un élément de texte, pas un <button> : la ligne se coupe alors comme dans un texte (« l'existence » reste entier)
  function press(ev: KeyboardEvent, w: number) {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
    a.select(w);
  }
  function leave() {
    a.hov = null;
  }
</script>

<div class={["blk", { note: block.role === "note", cur: a.cur === b }]} id={'blk-' + b}>
  <div class="orig">
    <span class="side">
      <span class="lab">{a.labels[b]}</span>
      <button
        type="button"
        class="rev {rv}"
        aria-pressed={rv === 'done'}
        aria-label={(rv === 'done' ? 'Relu : ' : rv === 'again' ? 'Modifié depuis la relecture : ' : 'Marquer comme relu : ') + a.labels[b]}
        title={rv === 'done' ? 'Relu. Cliquer pour retirer la marque.' : rv === 'again' ? 'Modifié depuis la relecture : à relire. Cliquer pour marquer relu.' : 'Marquer ce bloc comme relu (R)'}
        onclick={() => a.toggleReviewed(b)}>{rv === 'done' ? 'Relu' : rv === 'again' ? 'À revoir' : 'Relu ?'}</button
      >
    </span>
    <p class="txt {role}">{#if block.role === 'note'}<span class="nn">{block.n + '. '}</span>{/if}{#each segs.orig as s, i (i)}{#if s.call !== undefined}<sup class="call">{s.call}</sup>{:else}<span class={'o' + fcls(s.f) + (s.changed ? ' ch' : '') + (s.w !== undefined && s.w === linked ? ' lk' : '')}>{s.text}</span>{/if}{/each}</p>
  </div>
  <div class="mod">
    <p class="txt {role}">{#if block.role === 'note'}<span class="nn">{block.n + '. '}</span>{/if}{#each segs.mod as m, i (i)}{#if m.t === 'sep'}<span class={fcls(m.f)}>{m.text}</span>{:else if m.t === 'call'}<sup class="call">{m.n}</sup>{:else if m.t === 'pend'}<span class={'pend' + fcls(m.f)} title={m.title}>{m.text}</span>{:else}<span
          role="button"
          tabindex="0"
          id={'w-' + m.w}
          class={'w ' + m.kind + (chosen === m.w ? ' sel' : '') + (m.hit ? ' hit' : '')}
          aria-label={m.aria}
          aria-haspopup="dialog"
          onclick={() => a.select(m.w)}
          onkeydown={(ev) => press(ev, m.w)}
          onmouseenter={(ev) => enter(m.w, ev)}
          onmouseleave={leave}
          onfocus={(ev) => enter(m.w, ev)}
          onblur={leave}>{#each m.parts as pp, j (j)}<span class={fcls(pp.f)}>{pp.text}</span>{/each}</span
        >{/if}{/each}</p>
  </div>
</div>

<style>
  .blk { display: grid; grid-template-columns: 1fr 1fr; }
  @media (max-width: 899px) {
    .blk .orig { flex-direction: column; gap: 4px; }
    .blk .side { width: auto; flex-direction: row; align-items: center; gap: 8px; }
    .blk .orig, .blk .mod { padding-left: 12px; padding-right: 12px; }
  }
  .orig { display: flex; gap: 12px; padding: 18px 24px; background: var(--paper-2); }
  .mod { padding: 18px 24px; border-left: 1px solid var(--line); }
  .note .orig, .note .mod { padding-top: 4px; padding-bottom: 12px; }
  .blk.cur .orig { box-shadow: inset 3px 0 0 var(--blue); }
  .side { flex: none; width: 58px; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
  .lab { font-size: 12px; color: var(--muted); padding-top: 4px; white-space: nowrap; }
  .rev { margin-top: 4px; min-height: 26px; padding: 0 6px; border-radius: 6px; font-size: 12px; font-weight: 600; white-space: nowrap; border: 1px solid var(--field); background: #fff; color: var(--muted); }
  /* « Relu ? » n'encombre pas le texte : il apparaît au survol, au clavier et sur le bloc courant */
  .rev:not(.done):not(.again) { opacity: 0; }
  .blk:hover .rev, .blk.cur .rev, .rev:focus-visible { opacity: 1; }
  .rev.done { border-color: var(--green-line); background: var(--green-bg); color: var(--green); }
  .rev.again { border-color: var(--again-line); background: var(--again-bg); color: var(--again); }
  .txt { margin: 0; font-family: var(--serif); white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; flex: 1; }
  .p { font-size: 19px; line-height: 1.62; }
  .h1 { font-size: 25px; line-height: 1.25; font-weight: 600; letter-spacing: 0.02em; }
  .h2 { font-size: 21px; line-height: 1.35; font-weight: 500; }
  .h3 { font-size: 19px; line-height: 1.4; font-weight: 600; }
  .quote { font-size: 17px; line-height: 1.55; padding-left: 18px; border-left: 2px solid var(--field); }
  .l { font-size: 19px; line-height: 1.5; padding-left: 24px; }
  .note .txt { font-size: 15px; line-height: 1.5; color: var(--ink-2); }
  .nn { color: var(--muted); }
  .fi { font-style: italic; }
  .fb { font-weight: 600; }
  .fs { font-size: 0.68em; vertical-align: super; line-height: 0; }
  .call { font-family: var(--sans); font-size: 0.6em; font-weight: 600; line-height: 0; color: var(--blue); padding: 0 1px; }
  .o.ch { border-bottom: 1px dotted var(--touched); }
  .o.lk { background: var(--link-bg); box-shadow: 0 0 0 2px var(--link-bg); border-radius: 2px; }
  .w { cursor: pointer; }
  .w:hover { background: var(--seg); }
  .w.rule { padding: 0 1px; background: var(--blue-bg); border-bottom: 2px solid var(--blue); }
  .w.manual { padding: 0 1px; background: var(--violet-bg); border-bottom: 2px solid var(--violet); }
  .w.prop { text-decoration: underline dotted var(--amber) 2px; text-underline-offset: 4px; }
  .w.sel { outline: 2px solid var(--violet); outline-offset: 1px; }
  .w.hit { box-shadow: inset 0 -0.55em 0 var(--hit); }
  .pend { background: var(--pend-bg); border-bottom: 2px dashed var(--pend); }
</style>
