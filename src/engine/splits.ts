/**
 * Mots collés : l'élision s'écrivait sans apostrophe (« lautre », « quil » → « l'autre », « qu'il »).
 *
 * Trois sources :
 * - des mots grammaticaux, qui ne se lisent pas autrement (qu'il, d'un, n'est) ;
 * - des formes inconnues du lexique, faites d'un mot élidé et d'un mot connu (l'enfant, s'écria) ;
 * - des mots modernes qui se lisent aussi en deux (quelle : « qu'elle »), au cas par cas.
 *
 * Les deux dernières ne sont cherchées que si le texte écrit d'ordinaire l'élision sans
 * apostrophe : ailleurs, « lune » est la lune, et « lairai » un vieux verbe.
 */

import type { Doc } from './text';
import { isKnownWord, lexKey, type Lexicon } from './lexicon';
import { spellKey } from './near';
import type { RuleDef } from './rules';
import type { Analysis } from './analyse';

/** Mots élidés, et ce qui les suit : lus en deux mots dans tous les textes. */
const SURE = new Map<string, string>();
const sure = (clitics: string, words: string) => {
  for (const c of clitics.split(' ')) for (const w of words.split(' ')) SURE.set(lexKey(c + w), c + "'" + w);
};
sure('qu', "il ils on un une en aucun aucune aucuns autre autres autant après avec encore ainsi est était étaient avait avaient");
sure('lorsqu puisqu', 'il ils elle elles on un une en');
sure('jusqu', 'à au aux en ici');
sure('l', 'un on en autre');
sure('d', 'un autre autres autant autrui aucun aucune aucuns');
sure('n', 'est était étaient ont avait avaient avons avez aura auront aurait eut eurent en');
sure('j', 'ai avais aurai étais en');
sure('m', 'ont avait avaient en');
sure('s', 'est était étaient en ils');
sure('t', 'en');
sure('c', 'est était étaient');
for (const w of ["aujourd'hui", "quelqu'un", "quelqu'une"]) SURE.set(lexKey(w).replace("'", ''), w);
/** « nest » n'est pas un mot, mais une règle plus loin en ferait « net » : lu avant elle. */
const HIDDEN = new Map([['nest', "n'est"], ['quest', "qu'est"], ['sest', "s'est"]]);

/** « nest », « cest » : forme à protéger des autres propositions (s muet). */
export const hidesElision = (doc: Doc, x: string) => HIDDEN.has(x) || (x === 'cest' && writesSolid(doc));

/** Mots modernes qui se lisent aussi en deux. */
const EITHER = new Map(
  ["qu'elle", "qu'elles", "d'une", "l'une", "s'il", "s'en", "l'âme", "l'arme", "l'aide", "l'air", "l'avait", "l'avaient", "s'avait", "s'avaient"].map((x) => [lexKey(x).replace("'", ''), x] as const),
);

/** Mots qui comptent pour juger si le texte écrit l'élision sans apostrophe. */
const SIGNS = new Set('quil quils quelle quon quun quune dun lautre dautre dautres nest cest sest nestoit cestoit lon jay jai nay nont'.split(' '));
const CLITIC = /^(?:[cdjlmnst]|(?:jus|lors|puis|quoi)?qu)$/;

const lower = (x: string) => x.normalize('NFC').toLowerCase();
const signMemo = new WeakMap<Doc, boolean>();

/** Le texte écrit-il souvent l'élision sans apostrophe ? */
export function writesSolid(doc: Doc): boolean {
  const hit = signMemo.get(doc);
  if (hit !== undefined) return hit;
  const isSign = doc.forms.map((f) => SIGNS.has(lower(f).replace(/ſ/g, 's')));
  const isClitic = doc.forms.map((f) => CLITIC.test(lower(f).replace(/ſ/g, 's')));
  let solid = 0;
  let marked = 0;
  for (let w = 0; w < doc.wordForm.length; w++) {
    if (isSign[doc.wordForm[w]]) solid++;
    else if (isClitic[doc.wordForm[w]] && /^['’]/.test(doc.blocks[doc.wordBlock[w]].text.slice(doc.tokStart[doc.wordToken[w] + 1]))) marked++;
  }
  const v = solid > 1 && solid * 4 > marked;
  signMemo.set(doc, v);
  return v;
}

/** Forme de verbe conjugué : son radical se conjugue aussi en -aient. */
const ENDINGS = ['aient', 'èrent', 'erent', 'irent', 'ait', 'ant', 'ent', 'ons', 'ez', 'ai', 'as', 'a', 'es', 'e', 'er', 'it', 'is'];
const isVerb = (lex: Lexicon, w: string) => ENDINGS.some((e) => w.endsWith(e) && isKnownWord(lex, w.slice(0, -e.length) + 'aient'));

/** Un verbe à ces temps ne suit pas « d' ». */
const NOT_AFTER_D = /(?:ait|aient|ont|[eè]rent|ssent|oient)$/;
/** « doint » (donne), « lairai » (laisserai), « doncques », « meschine »… : mots anciens, pas des élisions. */
const OLD_WORDS = /^(?:d'oin[ts]|d'onc?ques|m'échines?|t'ôt[eé]s?|l'air(?:ai|as|a|ons|ez|ont|ais|ait|aient))$/;

/** Écriture simplifiée, sans la différence entre en et an, air et ar. */
const looseKey = (w: string) => spellKey(w).replace(/e(?=[nm])/g, 'a').replace(/ai(?=r)/g, 'a');
const bucket = (w: string) => {
  const c = lexKey(w).replace(/[aeiouyh]/g, '');
  return c.slice(0, 2);
};
const bucketMemo = new WeakMap<Lexicon, Map<string, string[] | Set<string>>>();

/** Simple variante d'écriture d'un mot moderne : « dedens » est « dedans », pas « d'edens ». */
function isSpelling(lex: Lexicon, form: string): boolean {
  let m = bucketMemo.get(lex);
  if (!m) {
    m = new Map();
    for (const w of lex.words()) {
      if (!'dlmnstjq'.includes(w[0])) continue;
      const b = bucket(w);
      const l = m.get(b) as string[] | undefined;
      if (l) l.push(w);
      else m.set(b, [w]);
    }
    bucketMemo.set(lex, m);
  }
  const b = bucket(form);
  let keys = m.get(b);
  if (!keys) return false;
  if (Array.isArray(keys)) m.set(b, (keys = new Set(keys.map(looseKey))));
  return keys.has(looseKey(form));
}

/** Coupe une forme inconnue du lexique en un mot élidé et un mot connu, ou null. */
function splitOf(lex: Lexicon, form: string, inText: (w: string) => boolean): string | null {
  const m = /^(qu|[ldnsmtj])([aeiouyhàâéèêëîïôœ].*)$/.exec(form);
  if (!m || m[2].length < 4 || !isKnownWord(lex, m[2])) return null;
  const [, c, w] = m;
  // après n', s', m', t', j' : un verbe, et que le texte emploie ailleurs s'il est court
  if (/[nsmtj]/.test(c) && !(isVerb(lex, w) && (w.length > 5 || inText(w)))) return null;
  if (c === 'qu' && w.length < 5) return null;
  if (c === 'd' && (NOT_AFTER_D.test(w) || (w.endsWith('ent') && isVerb(lex, w)))) return null;
  if (c === 's' && /(?:ons|ez)$/.test(w)) return null;
  // l' ne précède pas un pluriel (« lentiers »)
  if (c === 'l' && /[^e]s$/.test(w) && isKnownWord(lex, w.slice(0, -1))) return null;
  const to = c + "'" + (lex.has(w) ? w : lex.variants(w)[0]);
  return OLD_WORDS.test(to) || isSpelling(lex, form) ? null : to;
}

export interface SplitEx {
  /** Forme collée, telle que les règles déjà écrites la laissent. */
  from: string;
  /** Forme coupée ; puis la forme d'un seul tenant, si elle se lit aussi. */
  forms: readonly string[];
  n: number;
  /** Première occurrence. */
  w: number;
}

export interface SplitEval {
  sure: SplitEx[];
  sureN: number;
  /** Formes d'origine que la liste sûre coupe. */
  cut: ReadonlySet<string>;
  /** À trancher au cas par cas. */
  each: SplitEx[];
  eachN: number;
}

/**
 * Mots collés du texte. Ils sont reconnus une fois les propositions passées
 * (« laultre » → « lautre »), mais coupés dès la forme de départ : la liste se place avant elles.
 */
export function findSplits(doc: Doc, lex: Lexicon, an: Pick<Analysis, 'startForms' | 'finalForms' | 'locked'>, done?: ReadonlySet<number>): SplitEval {
  const solid = writesSolid(doc);
  const last = an.finalForms.map(lower);
  const inText = new Set(last);
  /** Formes qui commencent toujours par une majuscule : des noms propres, peut-être. */
  const small = new Set(last.filter((_, f) => /^\p{Ll}/u.test(doc.forms[f])));
  const read = (f: number): readonly string[] | null => {
    const end = last[f];
    const key = lexKey(end);
    const orig = lower(doc.forms[f]).replace(/ſ/g, 's');
    if (orig === 'cest') return solid ? ["c'est", 'cet'] : null;
    // « quan », « kan » : quand, et non « qu'en »
    if (/^(?:k|qu)an/.test(orig)) return null;
    const hidden = HIDDEN.get(orig);
    if (hidden) return [hidden];
    const either = solid && !/^sc/.test(orig) ? EITHER.get(key) : undefined;
    if (either) return [either, end];
    if (isKnownWord(lex, end)) return null;
    // les plus courts (« men », « lon ») se confondent avec d'autres mots anciens
    const known = SURE.get(key.replace(/z$/, 's'));
    if (known && (solid || key.length > 3 || /(?:ai|un)$/.test(key))) return [known.replace(/eut$/, /st$/.test(orig) ? 'eût' : 'eut')];
    const seen = (w: string) => inText.has(w);
    // la forme d'origine d'abord : « nentendez » a pu devenir « nentendes »
    const cut = solid && small.has(end) ? (splitOf(lex, orig, seen) ?? splitOf(lex, end, seen)) : null;
    return cut ? [cut] : null;
  };

  const memo = new Map<number, readonly string[] | null>();
  const found = new Map<string, SplitEx>();
  const cutForms = new Set<string>();
  for (let w = 0; w < doc.wordForm.length; w++) {
    const f = doc.wordForm[w];
    if (an.locked.has(f) || done?.has(w)) continue;
    let forms = memo.get(f);
    if (forms === undefined) memo.set(f, (forms = read(f)));
    if (!forms) continue;
    if (forms.length === 1) cutForms.add(doc.forms[f]);
    const from = lower(an.startForms[f]);
    const x = found.get(from);
    if (x) x.n++;
    else found.set(from, { from, forms, n: 1, w });
  }
  const all = [...found.values()].sort((x, y) => y.n - x.n);
  const sure = all.filter((x) => x.forms.length === 1);
  const each = all.filter((x) => x.forms.length > 1);
  const sum = (xs: SplitEx[]) => xs.reduce((s, x) => s + x.n, 0);
  return { sure, sureN: sum(sure), cut: cutForms, each, eachN: sum(each) };
}

/** Règles à créer, à placer avant les autres propositions : une liste sûre, une au cas par cas. */
export function splitRules(ev: SplitEval, keep: { sure: boolean; each: boolean }): Array<Omit<RuleDef, 'id' | 'prof'>> {
  const list = (xs: SplitEx[]) => xs.map((x) => x.from + ' = ' + x.forms.join(' / ')).join('\n');
  const out: Array<Omit<RuleDef, 'id' | 'prof'>> = [];
  if (keep.sure && ev.sure.length) out.push({ kind: 'list', cat: 'Jonctions', name: 'Mots collés', list: list(ev.sure) });
  if (keep.each && ev.each.length) out.push({ kind: 'list', cat: 'Jonctions', name: 'Mots collés à trancher', list: list(ev.each), choice: 'each' });
  return out;
}
