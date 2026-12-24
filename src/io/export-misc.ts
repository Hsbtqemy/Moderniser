/**
 * Autres exports : mots en attente (tableau), rapport de modernisation,
 * texte brut, aperçu des révisions.
 */

import { tokenText, type Engine, type Scope } from '../engine';
import type { TextMeta } from './import';
import { blockLabels, blocksInScope, pieces } from './walk';

/** Mot que les règles proposent de changer et que l'expert n'a pas encore tranché. */
export interface PendingRow {
  w: number;
  block: number;
  label: string;
  orig: string;
  current: string;
  proposals: string;
  rule: string;
  choiceRequired: boolean;
  context: string;
}

/** Contexte d'un mot : quelques mots avant et après, le mot entre crochets. */
export function contextParts(engine: Engine, w: number, span = 6, w2 = w): { left: string; word: string; right: string } {
  const doc = engine.doc;
  const ti = doc.wordToken[w];
  const tj = doc.wordToken[w2];
  const b = doc.wordBlock[w];
  const [t0, t1] = doc.blockTokens[b];
  const txt = (a: number, z: number) => {
    let s = '';
    for (let i = Math.max(t0, a); i < Math.min(t1, z); i++) s += tokenText(doc, i);
    return s.replace(/\uE000/g, '');
  };
  return { left: txt(ti - span, ti).trimStart(), word: txt(ti, tj + 1), right: txt(tj + 1, tj + 1 + span).trimEnd() };
}

/** Le même contexte en une ligne, le mot entre crochets. */
export function contextOf(engine: Engine, w: number, span = 6): string {
  const c = contextParts(engine, w, span);
  return c.left + '[' + c.word + ']' + c.right;
}

export function pendingRows(engine: Engine, scope: Scope = 'all'): PendingRow[] {
  const labels = blockLabels(engine.doc);
  const rows: PendingRow[] = [];
  for (const r of engine.rules) {
    if (r.off) continue;
    for (const it of engine.candidates(r.id, scope).items) {
      const block = engine.doc.wordBlock[it.w];
      rows.push({
        w: it.w,
        block,
        label: labels[block],
        orig: it.w2 !== undefined ? engine.span(it.w, it.w2) : engine.orig(it.w),
        current: it.before,
        proposals: it.forms.join(' / '),
        rule: r.label,
        choiceRequired: it.each,
        context: contextOf(engine, it.w),
      });
    }
  }
  return rows.sort((a, b) => a.w - b.w);
}

/** Tableau des mots en attente, séparé par des tabulations (s'ouvre dans un tableur). */
export function exportPendingTsv(rows: PendingRow[]): string {
  const c = (s: string) => String(s).replace(/[\t\n]/g, ' ');
  const head = ['Bloc', 'Mot (original)', 'Forme actuelle', 'Proposition(s)', 'Règle', 'Choix requis', 'Contexte'];
  return [head.join('\t')]
    .concat(rows.map((r) => [r.label, r.orig, r.current, r.proposals, r.rule, r.choiceRequired ? 'oui' : 'non', r.context].map(c).join('\t')))
    .join('\n');
}

/** Rapport de modernisation : règles dans l'ordre, nombre de mots touchés, bilan. */
export function exportReport(engine: Engine, meta: TextMeta, opts: { profileNames?: ReadonlyMap<string, string>; date?: Date } = {}): string {
  const st = engine.stats();
  const applied = new Map<string, number>();
  for (let w = 0; w < engine.wordCount; w++) for (const id of engine.decisionsOf(w).keys()) applied.set(id, (applied.get(id) ?? 0) + 1);
  const profs = [...new Set(engine.rules.map((r) => r.def.prof).filter((x): x is string => !!x))];
  const name = (id: string) => opts.profileNames?.get(id) ?? id;
  const lines = [
    'RAPPORT DE MODERNISATION',
    '',
    'Texte : ' + meta.title,
    'Date : ' + (opts.date ?? new Date()).toLocaleDateString('fr-FR'),
    'Profils : ' + (profs.length ? profs.map(name).join(', ') : '—'),
    '',
    'Règles, dans l’ordre d’application :',
  ];
  engine.rules.forEach((r, i) => {
    const prof = r.def.prof ? ' — ' + name(r.def.prof) : '';
    lines.push('  ' + (i + 1) + '. ' + r.label + prof + (r.off ? ' — désactivée dans ce texte' : ' — appliquée à ' + (applied.get(r.id) ?? 0) + ' mot(s)'));
  });
  const pending = engine.wordsWithPropositions().length;
  lines.push(
    '',
    'Mots modernisés par les règles : ' + st.modified + ' sur ' + st.words,
    'Corrections manuelles : ' + st.manual,
    'Mots avec propositions non tranchées : ' + pending,
  );
  return lines.join('\n');
}

/** Texte brut, modernisé ou d'origine : un bloc par paragraphe, notes à la fin. */
export function exportPlainText(engine: Engine, scope: Scope = 'all', mode: 'reg' | 'orig' = 'reg'): string {
  const doc = engine.doc;
  const inScope = blocksInScope(doc, scope);
  const body: string[] = [];
  const notes: string[] = [];
  doc.blocks.forEach((b, i) => {
    if (!inScope.has(i)) return;
    let calls = 0;
    const text = (mode === 'orig' ? b.text : engine.blockText(i)).replace(/\uE000/g, () => '[' + (b.calls?.[calls++] ?? '') + ']');
    if (b.role === 'note') notes.push(b.n + '. ' + text);
    else body.push(text);
  });
  return body.join('\n\n') + (notes.length ? '\n\n---\n\n' + notes.join('\n') : '') + '\n';
}

/** Passage de l'aperçu des révisions : inchangé, ou mot changé avec ses deux formes. */
export type RevisionPart = { text: string } | { orig: string; fin: string };

/** Début de la version à relire, tel que Word le montrera (sans les notes) : environ `max` caractères. */
export function revisionPreview(engine: Engine, scope: Scope = 'all', max = 6000): { parts: RevisionPart[]; cut: boolean } {
  const doc = engine.doc;
  const inScope = blocksInScope(doc, scope);
  const parts: RevisionPart[] = [];
  let buf = '';
  let n = 0;
  const flush = () => {
    if (buf) parts.push({ text: buf });
    buf = '';
  };
  for (let i = 0; i < doc.blocks.length; i++) {
    if (doc.blocks[i].role === 'note' || !inScope.has(i)) continue;
    if (n) buf += '\n\n';
    for (const p of pieces(engine, i)) {
      if (n >= max) {
        flush();
        return { parts, cut: true };
      }
      if (p.kind === 'call') buf += '[' + p.n + ']';
      else if (p.kind === 'sep') buf += p.text;
      else if (p.fin === p.orig) buf += p.orig;
      else {
        flush();
        parts.push({ orig: p.orig, fin: p.fin });
      }
      n += p.kind === 'call' ? 3 : p.kind === 'sep' ? p.text.length : p.orig.length;
    }
  }
  flush();
  return { parts, cut: false };
}
