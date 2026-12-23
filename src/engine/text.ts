/**
 * Découpage du texte en blocs et en mots.
 *
 * Le texte d'origine n'est jamais modifié : le moteur ne travaille que sur des
 * indices. Chaque mot reçoit un numéro (son rang dans le texte) et le numéro de
 * sa forme d'origine : tous les « eſt » du texte partagent la même forme, ce qui
 * permet de ne calculer qu'une fois ce qui vaut pour tous.
 */

export type Role = 'head' | 'p' | 'quote' | 'l' | 'note';

/** Passage mis en forme dans un bloc : [début, fin) en caractères, et ses marques (b gras, i italique, s exposant). */
export interface FormatSpan {
  from: number;
  to: number;
  f: string;
}

/** Caractère qui marque un appel de note dans le texte d'un bloc. Il ne fait partie d'aucun mot. */
export const NOTE_CALL = '\uE000';

export interface Block {
  role: Role;
  /** Niveau de titre (1, 2, 3) pour role = 'head'. */
  level?: number;
  /** Numéro de note pour role = 'note'. */
  n?: number;
  /** Style du document d'origine (« Titre 1 », « Citation »…). */
  style?: string;
  /** Texte du bloc ; chaque appel de note y est marqué par NOTE_CALL. */
  text: string;
  /** Passages mis en forme (absents : texte sans mise en forme). */
  spans?: FormatSpan[];
  /** Numéros des notes appelées dans le bloc, dans l'ordre des NOTE_CALL. */
  calls?: number[];
}

/** Marques de mise en forme de chaque caractère d'un passage [start, start + len) du bloc. */
export function formatAt(block: Block, start: number, len: number): string[] {
  const out = new Array<string>(len).fill('');
  if (!block.spans) return out;
  const end = start + len;
  for (const s of block.spans) {
    if (s.to <= start || s.from >= end) continue;
    for (let i = Math.max(s.from, start); i < Math.min(s.to, end); i++) out[i - start] = s.f;
  }
  return out;
}

export interface Doc {
  blocks: Block[];
  /**
   * Jetons (mots et passages entre les mots), gardés sous forme compacte :
   * début dans le texte du bloc, bloc, mot ou non. Le texte d'un jeton se lit
   * avec tokenText().
   */
  tokStart: Int32Array;
  tokBlock: Int32Array;
  tokWord: Uint8Array;
  /** Pour chaque mot (dans l'ordre du texte), l'indice de son jeton. */
  wordToken: Int32Array;
  /** Pour chaque mot, l'indice de sa forme d'origine dans `forms`. */
  wordForm: Int32Array;
  /** Pour chaque mot, l'indice de son bloc. */
  wordBlock: Int32Array;
  /** Formes d'origine distinctes. */
  forms: string[];
  /** Pour chaque bloc, l'intervalle [début, fin) de ses mots. */
  blockWords: Array<[number, number]>;
  /** Pour chaque bloc, l'intervalle [début, fin) de ses jetons. */
  blockTokens: Array<[number, number]>;
}

/** Lettres, marques diacritiques combinantes, esperluette et « et » tironien (« & » et « ⁊ » se traitent comme des mots). */
export const WORD_RE = /([\p{L}\p{M}&⁊]+)/u;
export const IS_WORD = /^[\p{L}\p{M}&⁊]+$/u;

export function tokenize(text: string): Array<{ text: string; word: boolean }> {
  return text
    .split(WORD_RE)
    .filter((x) => x !== '')
    .map((x) => ({ text: x, word: IS_WORD.test(x) }));
}

/** Nombre de jetons du texte. */
export const tokenCount = (doc: Doc) => doc.tokStart.length;

/** Texte d'un jeton. */
export function tokenText(doc: Doc, i: number): string {
  const b = doc.tokBlock[i];
  const end = i + 1 < doc.tokStart.length && doc.tokBlock[i + 1] === b ? doc.tokStart[i + 1] : doc.blocks[b].text.length;
  return doc.blocks[b].text.slice(doc.tokStart[i], end);
}

export function buildDoc(blocks: Block[]): Doc {
  const ts: number[] = [];
  const tb: number[] = [];
  const tw: number[] = [];
  const wt: number[] = [];
  const wf: number[] = [];
  const wb: number[] = [];
  const forms: string[] = [];
  const formIds = new Map<string, number>();
  const blockWords: Array<[number, number]> = [];
  const blockTokens: Array<[number, number]> = [];

  blocks.forEach((b, bi) => {
    const start = wt.length;
    const tStart = ts.length;
    let off = 0;
    for (const tk of tokenize(b.text)) {
      if (tk.word) {
        let id = formIds.get(tk.text);
        if (id === undefined) {
          id = forms.length;
          forms.push(tk.text);
          formIds.set(tk.text, id);
        }
        wt.push(ts.length);
        wf.push(id);
        wb.push(bi);
      }
      ts.push(off);
      tb.push(bi);
      tw.push(tk.word ? 1 : 0);
      off += tk.text.length;
    }
    blockWords.push([start, wt.length]);
    blockTokens.push([tStart, ts.length]);
  });

  return {
    blocks,
    tokStart: Int32Array.from(ts),
    tokBlock: Int32Array.from(tb),
    tokWord: Uint8Array.from(tw),
    wordToken: Int32Array.from(wt),
    wordForm: Int32Array.from(wf),
    wordBlock: Int32Array.from(wb),
    forms,
    blockWords,
    blockTokens,
  };
}

/** Texte brut : un paragraphe par ligne non vide. */
export function docFromPlainText(text: string): Doc {
  const blocks: Block[] = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => ({ role: 'p' as const, text: s }));
  return buildDoc(blocks);
}

/** Empreinte du texte, pour vérifier qu'un projet enregistré correspond bien au texte chargé. */
export function docFingerprint(doc: Doc): string {
  // FNV-1a 32 bits sur la suite des formes des mots
  let h = 0x811c9dc5;
  for (let i = 0; i < doc.wordForm.length; i++) {
    const s = doc.forms[doc.wordForm[i]];
    for (let j = 0; j < s.length; j++) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x20;
    h = Math.imul(h, 0x01000193);
  }
  return doc.wordForm.length + ':' + (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Section commençant au titre `head` : du titre jusqu'au bloc qui précède le
 * titre suivant de même niveau ou de niveau supérieur. Renvoie [début, fin].
 */
export function sectionRange(doc: Doc, head: number): { from: number; to: number } {
  const b = doc.blocks[head];
  if (!b || b.role !== 'head') return { from: head, to: head };
  const lv = b.level ?? 1;
  for (let i = head + 1; i < doc.blocks.length; i++) {
    const x = doc.blocks[i];
    if (x.role === 'head' && (x.level ?? 1) <= lv) return { from: head, to: i - 1 };
  }
  return { from: head, to: doc.blocks.length - 1 };
}
