/**
 * Règles de modernisation, écrites par l'expert.
 *
 * Trois types :
 * - `sub` : substitution de lettres (« ſ → s », « u → v entre voyelles ») ;
 * - `list` : liste de formes (« meſme = même », « connoiſſance = connaissance / connoissance ») ;
 * - `lex` : accents d'après le lexique moderne (« premiere » → « première ») ;
 * - `join` : jonction de deux mots voisins (« celle ci » → « celle-ci », « long temps » → « longtemps »).
 *
 * Une règle compilée transforme un mot : `fn(mot courant, mot d'origine, variante)`.
 * Une règle à variantes (« a → à / a ») propose plusieurs formes ; l'expert choisit.
 */

import { gridWord, type GridDef } from './grid';
import { EMPTY_LEXICON, fold, Lexicon } from './lexicon';

export type RuleKind = 'sub' | 'list' | 'lex' | 'join';
/** Ce qui lie deux mots joints : trait d'union, rien (mots soudés) ou espace. */
export type Link = 'hyphen' | 'solid' | 'space';
export type Position = 'any' | 'start' | 'end' | 'word';
export type Context = 'any' | 'v' | 'c';

export interface RuleExample {
  a: string;
  b: string;
}

/** Règle telle que l'expert l'écrit (et telle qu'elle est enregistrée dans un profil). */
export interface RuleDef {
  id: string;
  kind: RuleKind;
  /** Profil d'origine (« socle », « xvii », « texte »…). */
  prof?: string;
  /** Nom donné par l'expert ; à défaut, un libellé est construit. */
  name?: string;
  cat?: string;
  /** Motif et remplacement (type `sub`). Plusieurs remplacements séparés par « / » font des variantes. */
  from?: string;
  to?: string;
  pos?: Position;
  before?: Context;
  after?: Context;
  /** Liste « ancienne = moderne », une par ligne (type `list`) ; pour une jonction, « celle cy = celle-ci ». */
  list?: string;
  /** Grille de paradigme dont la liste est tirée (saisie seulement : le moteur lit `list`). */
  grid?: GridDef;
  /** Jonction : premiers mots et seconds mots (séparés par des espaces ou des virgules), et ce qui les lie. */
  left?: string;
  right?: string;
  link?: Link;
  /** Mots jamais modifiés par la règle. */
  exc?: string[];
  /** `each` : l'expert choisit la variante mot par mot ; `default` : la première variante s'applique. */
  choice?: 'default' | 'each';
  /** Liste de formes définitives : une fois la forme trouvée, les règles suivantes n'y touchent plus. Vrai par défaut. */
  final?: boolean;
  /** `exact` : respecter les majuscules et minuscules ; `ignore` (défaut) : indifférentes, la casse du mot est gardée. */
  cs?: 'ignore' | 'exact';
  /** Règle désactivée. */
  off?: boolean;
  ex?: RuleExample[];
  cex?: string[];
}

export interface CompiledRule {
  id: string;
  label: string;
  def: RuleDef;
  off: boolean;
  /** Nombre maximal de variantes. */
  maxVars: number;
  /** Choix mot par mot (règle à variantes avec choice = 'each'). */
  each: boolean;
  /** Liste de formes définitives. */
  final: boolean;
  fn(w: string, orig: string, vi: number): string;
  /** Pour une liste : le mot figure-t-il dans la liste ? */
  matches?(w: string, orig: string): boolean;
  /**
   * Jonction : forme des deux mots joints (forme courante et forme d'origine de chacun), ou null
   * s'ils ne sont pas concernés. La forme d'un mot seul n'est pas touchée (`fn` la rend telle quelle).
   */
  join?(l: string, r: string, ol: string, or: string, vi: number): string | null;
  /** Jonction : premiers mots reconnus, sous forme repliée (voir `fold`). */
  joinFirst?: ReadonlySet<string>;
  /** Jonction : seconds mots reconnus, sous forme repliée. */
  joinSecond?: ReadonlySet<string>;
}

export const LINK_TEXT: Record<Link, string> = { hyphen: '-', solid: '', space: ' ' };
const LINK_NAME: Record<Link, string> = { hyphen: 'trait d’union', solid: 'soudés', space: 'séparés' };

/** Mots d'un champ de jonction : séparés par des espaces, des virgules ou des points-virgules. */
export function joinWords(s: string | undefined): string[] {
  return [...new Set((s ?? '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];
}

/** Lignes d'une liste de jonctions : « premier second = forme / variante ». */
export function parseJoinList(txt: string | undefined): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const line of (txt || '').split('\n')) {
    const i = line.indexOf('=');
    if (i < 0) continue;
    const words = line.slice(0, i).trim().split(/[\s\-‐'’]+/).filter(Boolean);
    if (words.length !== 2) continue;
    const vals = line.slice(i + 1).split('/').map((v) => v.trim()).filter(Boolean);
    if (vals.length) m.set(fold(words[0]) + ' ' + fold(words[1]), vals);
  }
  return m;
}

export const VOWELS = 'aeiouyàâäéèêëîïôöûùüœæ';
const VOWEL_CLASS = '[' + VOWELS + VOWELS.toUpperCase() + ']';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CONS_CLASS = '(?!' + VOWEL_CLASS + ')\\p{L}';

/**
 * Motif indifférent aux majuscules, lettre par lettre : [eE][sS][tT].
 * On n'utilise pas le drapeau « i » des expressions régulières, qui rapproche
 * aussi des lettres distinctes : avec lui, « s » trouve le s long « ſ ».
 * Seules les vraies paires majuscule/minuscule sont rapprochées.
 * Une lettre accentuée se trouve aussi sous sa forme décomposée (õ = o + tilde).
 */
function caseless(s: string): string {
  let out = '';
  for (const c of s.normalize('NFC')) {
    const d = c.normalize('NFD');
    if (d !== c) {
      const up = c.toUpperCase();
      const forms = new Set([c, c.toLowerCase(), up, d, c.toLowerCase().normalize('NFD'), up.normalize('NFD')]);
      out += '(?:' + [...forms].map(esc).join('|') + ')';
      continue;
    }
    const lo = c.toLowerCase();
    const up = c.toUpperCase();
    if (lo !== up && lo.length === 1 && up.length === 1 && up.toLowerCase() === lo && lo.toUpperCase() === up) out += '[' + esc(lo) + esc(up) + ']';
    else out += esc(c);
  }
  return out;
}

function ctxRe(c: Context | undefined, side: 'b' | 'a'): string {
  if (!c || c === 'any') return '';
  const cls = c === 'v' ? VOWEL_CLASS : CONS_CLASS;
  return side === 'b' ? '(?<=' + cls + ')' : '(?=' + cls + ')';
}

/** Reporte la casse du texte remplacé sur le remplacement (EST → EST, Eſt → Est). */
export function keepCase(src: string, rep: string): string {
  if (!rep) return rep;
  // une seule lettre et ses signes (« Qͥ ») n'est pas un mot en capitales
  const letters = src.length > 1 ? src.replace(/\p{M}/gu, '').length : 1;
  if (letters > 1 && src === src.toUpperCase() && src !== src.toLowerCase()) return rep.toUpperCase();
  const c = src[0];
  if (c && c !== c.toLowerCase()) return rep[0].toUpperCase() + rep.slice(1);
  return rep;
}

/** Lit une liste « ancienne = moderne / variante », une entrée par ligne. */
export function parseList(txt: string | undefined, exact: boolean): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const line of (txt || '').split('\n')) {
    const i = line.indexOf('=');
    if (i < 0) continue;
    const raw = line.slice(0, i).trim();
    const key = exact ? raw : raw.toLowerCase();
    const vals = line
      .slice(i + 1)
      .split('/')
      .map((v) => v.trim())
      .filter(Boolean);
    if (key && vals.length) m.set(key, vals);
  }
  return m;
}

/** Libellé lisible d'une règle, quand l'expert ne l'a pas nommée. */
export function autoLabel(r: RuleDef): string {
  if (r.kind === 'lex') return 'Accents d’après le lexique moderne';
  if (r.kind === 'join') {
    const L = joinWords(r.left);
    const R = joinWords(r.right);
    const few = (xs: string[]) => (xs.length > 3 ? xs.slice(0, 3).join(', ') + '…' : xs.join(', '));
    if (L.length && R.length) return few(L) + ' + ' + few(R) + ' : ' + LINK_NAME[r.link ?? 'hyphen'];
    const n = parseJoinList(r.list).size;
    return n ? 'Jonctions (' + n + ')' : 'Nouvelle jonction';
  }
  const cs = r.cs === 'exact' ? ' · casse exacte' : '';
  if (r.kind === 'list' && r.grid && gridWord(r.grid)) return 'Grille « ' + gridWord(r.grid) + ' » (' + parseList(r.list, r.cs === 'exact').size + ')' + cs;
  if (r.kind === 'list') return 'Liste de formes (' + parseList(r.list, r.cs === 'exact').size + ')' + cs;
  if (!r.from) return 'Nouvelle règle';
  let q = '';
  if (r.pos === 'word') q = ' (mot entier)';
  else if (r.before === 'v' && r.after === 'v') q = ' entre voyelles';
  else {
    const parts: string[] = [];
    if (r.pos === 'start') parts.push('en début de mot');
    else if (r.pos === 'end') parts.push('en fin de mot');
    if (r.before && r.before !== 'any') parts.push('après ' + (r.before === 'v' ? 'voyelle' : 'consonne'));
    if (r.after && r.after !== 'any') parts.push('devant ' + (r.after === 'v' ? 'voyelle' : 'consonne'));
    if (parts.length) q = ' ' + parts.join(', ');
  }
  return r.from + ' → ' + (r.to || '∅') + q + cs;
}

const identity = (w: string) => w;

export function compileRule(r: RuleDef, lexicon: Lexicon = EMPTY_LEXICON): CompiledRule {
  const label = (r.name || '').trim() || autoLabel(r);
  const exc = new Set((r.exc || []).map((x) => x.toLowerCase()));
  const excluded = (w: string, o: string) => exc.size > 0 && (exc.has(w.toLowerCase()) || exc.has(o.toLowerCase()));
  const base = { id: r.id, label, def: r, off: !!r.off, final: false };

  if (r.off) return { ...base, maxVars: 1, each: false, fn: identity };

  if (r.kind === 'join') {
    const pairs = parseJoinList(r.list);
    const link = LINK_TEXT[r.link ?? 'hyphen'];
    // « la là » : la forme accentuée l'emporte sur celle qui n'en diffère que par les accents
    const classOf = (s: string | undefined) => {
      const m = new Map<string, string>();
      for (const x of joinWords(s)) {
        const k = fold(x);
        if (!m.has(k) || x.toLowerCase() !== k) m.set(k, x);
      }
      return m;
    };
    const L = classOf(r.left);
    const R = classOf(r.right);
    const first = new Set<string>([...pairs.keys()].map((k) => k.slice(0, k.indexOf(' '))));
    if (R.size) for (const k of L.keys()) first.add(k);
    const second = new Set<string>([...pairs.keys()].map((k) => k.slice(k.indexOf(' ') + 1)));
    if (L.size) for (const k of R.keys()) second.add(k);
    let maxVars = 1;
    for (const v of pairs.values()) maxVars = Math.max(maxVars, v.length);
    const join = (l: string, rr: string, ol: string, or: string, vi: number): string | null => {
      if (exc.size && (excluded(l, ol) || excluded(rr, or))) return null;
      const fl = fold(l);
      const fr = fold(rr);
      const v = pairs.get(fl + ' ' + fr) ?? (l === ol && rr === or ? undefined : pairs.get(fold(ol) + ' ' + fold(or)));
      if (v) return keepCase(l, v[vi] ?? v[0]);
      const ml = L.get(fl) ?? L.get(fold(ol));
      const mr = R.get(fr) ?? R.get(fold(or));
      if (ml === undefined || mr === undefined || vi > 0) return null;
      return keepCase(l, ml) + link + (link === '' ? mr : keepCase(rr, mr));
    };
    return { ...base, maxVars, each: maxVars > 1 && r.choice === 'each', fn: identity, join, joinFirst: first, joinSecond: second };
  }

  if (r.kind === 'lex') {
    const fn = (w: string, o: string, vi: number) => {
      if (excluded(w, o) || lexicon.has(w)) return w;
      const c = lexicon.variants(w);
      return c.length ? keepCase(w, c[vi] ?? c[0]) : w;
    };
    // un mot a au plus maxVariants formes de même clé, dont lui-même s'il existe : maxVariants variantes au plus
    return { ...base, maxVars: Math.max(1, lexicon.maxVariants), each: r.choice === 'each', fn };
  }

  if (r.kind === 'list') {
    const exact = r.cs === 'exact';
    const m = parseList(r.list, exact);
    const key = (x: string) => (exact ? x : x.toLowerCase());
    let maxVars = 1;
    for (const v of m.values()) maxVars = Math.max(maxVars, v.length);
    const lookup = (w: string, o: string) => m.get(key(w)) ?? m.get(key(o));
    const fn = (w: string, o: string, vi: number) => {
      if (excluded(w, o)) return w;
      const v = lookup(w, o);
      if (!v) return w;
      const rep = v[vi] ?? v[0];
      return exact ? rep : keepCase(w, rep);
    };
    const matches = (w: string, o: string) => !excluded(w, o) && !!lookup(w, o);
    return { ...base, maxVars, each: maxVars > 1 && r.choice === 'each', final: r.final !== false, fn, matches };
  }

  // substitution
  if (!r.from) return { ...base, maxVars: 1, each: false, fn: identity };
  const vars = (r.to || '').split('/').map((x) => x.trim());
  const filled = vars.filter(Boolean);
  const maxVars = Math.max(1, filled.length);
  const exact = r.cs === 'exact';
  let body = exact ? esc(r.from) : caseless(r.from);
  if (r.pos === 'word') body = '^' + body + '$';
  else {
    body = ctxRe(r.before, 'b') + body + ctxRe(r.after, 'a');
    if (r.pos === 'start') body = '^' + body;
    if (r.pos === 'end') body = body + '$';
  }
  let re: RegExp | null;
  try {
    re = new RegExp(body, 'gu');
  } catch {
    re = null;
  }
  const fn = (w: string, o: string, vi: number) => {
    if (!re || excluded(w, o)) return w;
    const to = vars.length > 1 ? (filled[vi] ?? vars[0]) : (r.to ?? '');
    return w.replace(re, (s) => (exact ? to : keepCase(s, to)));
  };
  return { ...base, maxVars, each: maxVars > 1 && r.choice === 'each', fn };
}

/** Toutes les formes distinctes qu'une règle peut donner pour un mot. */
export function formsOf(rule: CompiledRule, w: string, orig: string): string[] {
  const out: string[] = [];
  if (rule.join) {
    // jonction : « celle ci » ou « celle-ci » se lit comme deux mots
    const m = /^(\S+?)[\s\-‐'’]+(\S+)$/u.exec(w.trim());
    if (!m) return [w];
    for (let i = 0; i < rule.maxVars; i++) {
      const f = rule.join(m[1], m[2], m[1], m[2], i) ?? w;
      if (!out.includes(f)) out.push(f);
    }
    return out;
  }
  for (let i = 0; i < rule.maxVars; i++) {
    const f = rule.fn(w, orig, i);
    if (!out.includes(f)) out.push(f);
  }
  return out;
}

/**
 * Règle tirée d'une correction faite à la main : ce qui change entre la forme donnée par les règles
 * et la forme corrigée. Un petit écart (3 caractères au plus) donne une substitution, placée en
 * début ou en fin de mot si l'écart s'y trouve ; un écart plus large donne une liste de formes.
 */
export function ruleFromCorrection(base: string, target: string, orig = base): Omit<RuleDef, 'id' | 'prof'> | null {
  if (!target || base === target) return null;
  const A = [...base];
  const B = [...target];
  const lo = (c: string | undefined) => (c ?? '').toLowerCase();
  let p = 0;
  while (p < A.length && p < B.length && lo(A[p]) === lo(B[p])) p++;
  let s = 0;
  while (s < A.length - p && s < B.length - p && lo(A[A.length - 1 - s]) === lo(B[B.length - 1 - s])) s++;
  // seule la casse change : une liste de formes
  if (p === A.length && p === B.length) return { kind: 'list', cat: 'Graphie', list: orig + ' = ' + target };
  // un ajout pur : on prend un caractère voisin pour avoir quelque chose à remplacer
  if (A.length - s - p === 0) {
    if (p > 0) p--;
    else s--;
  }
  const from = A.slice(p, A.length - s).join('').toLowerCase();
  const to = B.slice(p, B.length - s).join('').toLowerCase();
  // la casse change hors de l'écart (sainct-esprit → Saint-Esprit) : une substitution ne la rendrait pas
  const sameCase = A.slice(0, p).join('') === B.slice(0, p).join('') && A.slice(A.length - s).join('') === B.slice(B.length - s).join('');
  if (!sameCase || [...from].length > 3 || [...to].length > 3) return { kind: 'list', cat: 'Graphie', list: orig + ' = ' + target };
  const pos: RuleDef['pos'] = p === 0 && s === 0 ? 'word' : p === 0 ? 'start' : s === 0 ? 'end' : 'any';
  const r: Omit<RuleDef, 'id' | 'prof'> = { kind: 'sub', cat: 'Graphie', from, to, ex: [{ a: base, b: target }] };
  if (pos !== 'any') r.pos = pos;
  return r;
}
