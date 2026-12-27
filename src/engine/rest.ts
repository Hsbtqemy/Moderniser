/**
 * Mots à vérifier dans la version modernisée telle qu'elle est, quand les règles ont fait leur
 * travail : ceux que le lexique ne connaît pas, et ceux qu'il connaît mais qui sont plus
 * souvent, dans un texte ancien, la graphie d'un autre mot (« teste » : tête).
 *
 * Le lexique est pris au pied de la lettre : « devotion », à un accent près, n'est pas
 * reconnu. Les mots corrigés à la main ou joints sont tranchés : ils n'y figurent pas.
 */

import type { Engine, Scope } from './engine';
import { isKnownWord, OLD_SPELLINGS, type Lexicon } from './lexicon';
import { tokenText } from './text';

export interface RestForm {
  /** Forme modernisée actuelle, en minuscules : une ligne par forme. */
  key: string;
  /** Forme actuelle, telle qu'à sa première occurrence. */
  form: string;
  /** Forme d'origine de la première occurrence. */
  orig: string;
  words: number[];
  /** Toujours avec une majuscule initiale : peut-être un nom propre. */
  name: boolean;
  /** Mot du lexique, mais peut-être ancien : les formes modernes auxquelles il peut répondre. */
  old?: readonly string[];
}

export const restKey = (form: string) => form.normalize('NFC').toLowerCase();

const ROMAN = /^[IVXLCDM]+$/;
const CAPITALIZED = /^\p{Lu}\p{M}*[^\p{Lu}]+$/u;
/** « le nôtre », « du vôtre » : le pronom garde son accent. */
const PRONOUN_AFTER = new Set(['le', 'la', 'les', 'du', 'des', 'au', 'aux']);

/** Mots élidés absents du lexique sous cette forme : « entr'ouvrir ». */
const ELIDED = new Set(['entr']);

/** La forme est-elle un mot moderne, tel quel ? Une forme en plusieurs mots l'est si chacun l'est. */
export function isModern(lex: Lexicon, form: string): boolean {
  if (ROMAN.test(form) || /^\p{Lu}$/u.test(form)) return true;
  const k = restKey(form).replace(/’/g, "'").replace(/[‐‑]/g, '-');
  if (lex.has(k)) return true;
  // en capitales, les accents sont facultatifs
  if (form.length > 1 && form === form.toUpperCase() && form !== form.toLowerCase() && isKnownWord(lex, k)) return true;
  const parts = k.split(/[\s'-]+/).filter(Boolean);
  return parts.length > 1 && parts.every((p) => lex.has(p) || ELIDED.has(p));
}

/** Mots à vérifier, une entrée par forme, la plus fréquente d'abord, puis par ordre alphabétique. */
export function formsToCheck(engine: Engine, lex: Lexicon, scope: Scope = 'all'): RestForm[] {
  if (!lex.size) return [];
  const d = engine.doc;
  const [from, to] = scope === 'all' ? [0, engine.wordCount] : [d.blockWords[scope.from]?.[0] ?? 0, d.blockWords[scope.to]?.[1] ?? 0];
  // « aujourd'hui » compte pour deux mots dans le texte : le composé fait foi
  const linked = (w: number, side: 1 | -1): string | null => {
    const t = d.wordToken[w];
    const o = w + side;
    if (o < 0 || o >= engine.wordCount || d.wordToken[o] !== t + 2 * side || d.wordBlock[o] !== d.wordBlock[w]) return null;
    const sep = tokenText(d, t + side);
    return /^['’]$/.test(sep) ? "'" : /^[-‐‑]$/.test(sep) ? '-' : null;
  };
  const inCompound = (w: number, key: string): boolean => {
    const r = linked(w, 1);
    if (r && ((r === "'" && ELIDED.has(key)) || lex.has(key + r + restKey(engine.form(w + 1))))) return true;
    const l = linked(w, -1);
    return !!l && lex.has(restKey(engine.form(w - 1)) + l + key);
  };
  const looksOld = (w: number, key: string): boolean => {
    // « i'ai », jamais « i » seul
    if (key === 'i') return linked(w, 1) === "'";
    if (key !== 'nôtre' && key !== 'vôtre') return true;
    return w === 0 || d.wordBlock[w - 1] !== d.wordBlock[w] || !PRONOUN_AFTER.has(restKey(engine.form(w - 1)));
  };
  const by = new Map<string, RestForm>();
  for (const g of engine.openForms()) {
    const key = restKey(g.form);
    const modern = isModern(lex, g.form);
    const old = modern ? OLD_SPELLINGS.get(key) : undefined;
    if (modern && !old) continue;
    const words = g.words.filter((w) => w >= from && w < to && (old ? looksOld(w, key) : !inCompound(w, key)));
    if (!words.length) continue;
    const name = CAPITALIZED.test(g.form);
    const x = by.get(key);
    if (!x) {
      by.set(key, { key, form: g.form, orig: g.orig, words, name, ...(old && { old }) });
      continue;
    }
    if (words[0] < x.words[0]) {
      x.form = g.form;
      x.orig = g.orig;
    }
    for (const w of words) x.words.push(w);
    x.name &&= name;
  }
  const out = [...by.values()];
  for (const x of out) x.words.sort((a, b) => a - b);
  return out.sort((a, b) => b.words.length - a.words.length || a.key.localeCompare(b.key, 'fr'));
}
