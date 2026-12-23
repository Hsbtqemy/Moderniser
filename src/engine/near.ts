/**
 * Formes du texte proches d'une forme moderne (« bonne » : bone, boene, bonne),
 * pour remplir une grille de paradigme. Des règles d'écriture seulement : on ramène
 * les graphies anciennes et modernes à une même écriture, puis on compte les écarts.
 */

import { fold, isKnownWord, type Lexicon } from './lexicon';
import type { Doc } from './text';

/** Écriture simplifiée, commune aux graphies anciennes et modernes. */
export function spellKey(w: string): string {
  return fold(w)
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'e')
    .replace(/[^a-z]/g, '')
    .replace(/ph/g, 'f')
    .replace(/h/g, '')
    .replace(/qu?|k/g, 'c')
    .replace(/y|j/g, 'i')
    .replace(/v/g, 'u')
    .replace(/[xz]/g, 's')
    .replace(/(.)\1+/g, '$1')
    .replace(/([aeou])l(?=[^aeiou])/g, '$1u') // hault, chevals : haut, chevaux
    .replace(/uu/g, 'u')
    .replace(/s(?=[bcdfglmnpqrt])/g, '') // teste : tête
    .replace(/[cp](?=t)/g, '') // faict, escript
    .replace(/g(?=n)|(?<=n)g$/g, '') // ung, besoing
    .replace(/[dtcfp](?=s$)/g, '') // enfants : enfans
    .replace(/d$/, 't') // grand : grant
    .replace(/g$/, 'c')
    .replace(/m$/, 'n')
    .replace(/(.)\1+/g, '$1');
}

const VOWEL = /[aeiou]/;
/** Coût d'une lettre en plus, en moins ou changée : une voyelle compte peu, l'initiale compte plus. */
const cost = (c: string, i: number) => (VOWEL.test(c) ? (i === 0 ? 1 : 0.5) : i === 0 ? 2.5 : 1.25);
/** Au-delà, deux graphies ne sont pas rapprochées. */
const MAX_GAP = 1.25;

/** Écart entre deux écritures simplifiées, abandonné au-delà de `max`. */
export function spellGap(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) * 0.5 > max) return Infinity;
  let prev = [0];
  for (let j = 1; j <= b.length; j++) prev[j] = prev[j - 1] + cost(b[j - 1], j - 1);
  for (let i = 1; i <= a.length; i++) {
    const ca = cost(a[i - 1], i - 1);
    const row = [prev[0] + ca];
    let low = row[0];
    for (let j = 1; j <= b.length; j++) {
      const cb = cost(b[j - 1], j - 1);
      row[j] = Math.min(prev[j] + ca, row[j - 1] + cb, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : Math.max(ca, cb)));
      if (row[j] < low) low = row[j];
    }
    if (low > max) return Infinity;
    prev = row;
  }
  return prev[b.length] > max ? Infinity : prev[b.length];
}

export interface SpelledForm {
  form: string;
  n: number;
  /** Première occurrence. */
  w: number;
  key: string;
}

const memo = new WeakMap<Doc, SpelledForm[]>();

/** Formes d'origine du texte, en minuscules, avec leur nombre et leur écriture simplifiée. */
export function textFormKeys(doc: Doc): SpelledForm[] {
  const hit = memo.get(doc);
  if (hit) return hit;
  const all = new Map<string, SpelledForm>();
  const byId: Array<SpelledForm | undefined> = [];
  for (let w = 0; w < doc.wordForm.length; w++) {
    const id = doc.wordForm[w];
    let t = byId[id];
    if (!t) {
      const form = doc.forms[id].toLowerCase();
      t = all.get(form) ?? { form, n: 0, w, key: spellKey(form) };
      all.set(form, t);
      byId[id] = t;
    }
    t.n++;
  }
  const out = [...all.values()].filter((x) => x.key);
  memo.set(doc, out);
  return out;
}

export interface NearForm {
  form: string;
  n: number;
  w: number;
  /** Écart avec chaque forme moderne donnée, dans le même ordre (Infinity : trop loin). */
  gaps: number[];
}

/**
 * Formes du texte proches d'au moins une des formes modernes données. Un mot moderne
 * connu (« bien » pour « bon ») n'est retenu que s'il en diffère d'une voyelle au plus.
 */
export function nearForms(text: readonly SpelledForm[], modern: readonly string[], lex: Lexicon): NearForm[] {
  const keys = modern.map(spellKey);
  const own = new Set(modern.map((m) => m.toLowerCase()));
  const out: NearForm[] = [];
  for (const t of text) {
    const known = !own.has(t.form) && isKnownWord(lex, t.form);
    const gaps = keys.map((k) => {
      // un mot moderne connu passe après les autres, et seulement s'il est tout proche
      const g = k ? spellGap(t.key, k, known ? 0.5 : MAX_GAP) : Infinity;
      return known && g > 0 ? g + 0.5 : g;
    });
    if (Math.min(...gaps) < Infinity) out.push({ form: t.form, n: t.n, w: t.w, gaps });
  }
  return out;
}
