/**
 * Parcours d'un bloc pour l'export : mots (forme d'origine, forme modernisée,
 * mise en forme), passages entre les mots, appels de note.
 */

import { NOTE_CALL, formatAt, tokenText, type Doc, type Engine, type ManualEntry, type Scope } from '../engine';
import type { Fmt } from './format';

export type Piece =
  /** Un mot ; ou deux mots joints (`w2` : le second), `orig` couvrant alors les deux et ce qui les sépare. */
  | { kind: 'word'; w: number; w2?: number; orig: string; fin: string; fa: Fmt[]; manual?: ManualEntry }
  | { kind: 'sep'; text: string; f: Fmt }
  | { kind: 'call'; n: number };

export function* pieces(engine: Engine, b: number): Generator<Piece> {
  const doc = engine.doc;
  const block = doc.blocks[b];
  const [t0, t1] = doc.blockTokens[b];
  let w = doc.blockWords[b][0];
  let off = 0;
  let ci = 0;
  for (let i = t0; i < t1; i++) {
    const tk = { text: tokenText(doc, i), word: doc.tokWord[i] === 1 };
    if (tk.word) {
      const j = engine.junction(w);
      if (j && j.left === w) {
        const orig = engine.span(w, j.right);
        yield { kind: 'word', w, w2: j.right, orig, fin: j.text, fa: formatAt(block, off, orig.length), manual: engine.manual(w) };
        off += orig.length;
        i = doc.wordToken[j.right];
        w = j.right + 1;
        continue;
      }
    }
    const fa = formatAt(block, off, tk.text.length);
    if (tk.word) {
      yield { kind: 'word', w, orig: tk.text, fin: engine.form(w), fa, manual: engine.manual(w) };
      w++;
    } else {
      // découpe le passage selon les appels de note et la mise en forme
      let buf = '';
      let cur = fa[0] ?? '';
      for (let j = 0; j < tk.text.length; j++) {
        const ch = tk.text[j];
        if (ch === NOTE_CALL) {
          if (buf) yield { kind: 'sep', text: buf, f: cur };
          buf = '';
          yield { kind: 'call', n: block.calls?.[ci++] ?? 0 };
          continue;
        }
        if (fa[j] !== cur && buf) {
          yield { kind: 'sep', text: buf, f: cur };
          buf = '';
        }
        cur = fa[j];
        buf += ch;
      }
      if (buf) yield { kind: 'sep', text: buf, f: cur };
    }
    off += tk.text.length;
  }
}

/** Libellé de chaque bloc : « Titre », « § 3 », « Note 2 », « Citation », « Vers ». */
export function blockLabels(doc: Doc): string[] {
  let np = 0;
  return doc.blocks.map((b) =>
    b.role === 'p' ? '§ ' + ++np : b.role === 'note' ? 'Note ' + b.n : b.role === 'head' ? 'Titre' : b.role === 'quote' ? 'Citation' : 'Vers',
  );
}

/** Indice du bloc de chaque note, par numéro. */
export function noteBlocks(doc: Doc): Map<number, number> {
  const m = new Map<number, number>();
  doc.blocks.forEach((b, i) => {
    if (b.role === 'note' && b.n !== undefined) m.set(b.n, i);
  });
  return m;
}

/** Blocs compris dans la portée ; une note suit le bloc qui l'appelle. */
export function blocksInScope(doc: Doc, scope: Scope): Set<number> {
  const out = new Set<number>();
  const notes = noteBlocks(doc);
  doc.blocks.forEach((b, i) => {
    if (b.role === 'note') return;
    if (scope !== 'all' && (i < scope.from || i > scope.to)) return;
    out.add(i);
    for (const n of b.calls ?? []) {
      const nb = notes.get(n);
      if (nb !== undefined) out.add(nb);
    }
  });
  return out;
}
