/**
 * Jonctions proposées d'après le lexique — sans intelligence artificielle.
 *
 * Deux sources :
 * - les formes composées du lexique (peut-être, au-dessus, aujourd'hui) ;
 * - une liste de mots grammaticaux aujourd'hui soudés (longtemps, lorsque) : le
 *   lexique ne dit pas qu'un mot vient de deux autres, et chercher toutes les
 *   soudures possibles donnerait « par tir » → « partir ».
 *
 * Seules les paires présentes dans le texte sont retenues. Une paire qui se lit
 * aussi en deux mots (quelque fois, peut être) va dans une règle au cas par cas,
 * avec les deux formes au choix.
 */

import type { Doc } from './text';
import { fold, type Lexicon } from './lexicon';
import { compileRule, type RuleDef } from './rules';
import { JOINABLE } from './engine';

/** Mots soudés qui ne se lisent guère en deux mots. */
const SOLID = [
  'long temps', 'lors que', 'lors qu', 'puis que', 'puis qu', 'toute fois', 'ce pendant', 'en suite', 'mal gré', 'par mi', 'non obstant',
  'de puis', 'de hors', 'des sus', 'au tant', 'en core', 'com bien', 'main tenant', 'plu part', 'tous jours = toujours',
  'le quel', 'la quelle', 'les quels', 'les quelles', 'au quel', 'aux quels', 'aux quelles', 'du quel', 'des quels', 'des quelles',
];

/** Mots soudés dont les deux mots séparés se lisent aussi : l'expert choisit. */
const SOLID_OR_NOT = [
  'quelque fois', 'autre fois', 'par fois', 'sur tout', 'par tout', 'en fin', 'quoi que', 'quoi qu', 'pour quoi', 'pour tant', 'quel que = quelque',
  'plus tôt = plutôt', 'aussi tôt', 'bien tôt', 'si tôt', 'd avantage = davantage', 'au tour', 'au près', 'en semble', 'en vers', 'de dans', 'des sous',
  'de bout', 'de main', 'beau coup', 'ce la = cela', 'ce ci = ceci', 'si non', 'bon heur', 'mal heur', 'gentil homme',
];

/** Formes composées qui ne se lisent guère en deux mots ; les autres se choisissent au cas par cas. */
const SURE = [
  /^(moi|toi|soi|lui|elle|nous|vous|eux|elles)-mêmes?$/,
  /^(celui|celle|ceux|celles)-(ci|là)$/,
  /^là-(bas|haut|dessus|dessous|dedans)$/,
  /^ci-(dessus|dessous|devant|après|contre|joint|inclus)$/,
  /^au-(dessus|dessous|dedans|dehors|devant|delà)$/,
  /^par-(dessus|dessous|delà)$/,
  /^quelques-(uns|unes)$/,
  /^(dix|vingt|trente|quarante|cinquante|soixante)-(deux|trois|quatre|cinq|six|sept|huit|neuf|dix)$/,
  /^(ici-bas|jusque-là|aujourd'hui|avant-hier)$/,
];

/**
 * Mots outils : une forme composée qui en contient un (« chez-moi », « sur-moi », « par-là ») se confond
 * avec une suite ordinaire (« chez moi ») ; elle n'est pas proposée, sauf si elle figure dans SURE.
 */
const TOOLS = new Set(
  ('a à au aux de des du en y le la les l un une et ou où ni on ce ci sur sous chez contre par pour sans entre vers avec avant après dans hors malgré ' +
    'je tu il ils moi toi soi lui elle elles nous vous eux me te se que qui quoi va vu dit fait plus trop non si')
    .split(' ')
    .map(fold),
);

/** Paire connue : formes proposées ; plusieurs formes = au cas par cas. */
type Known = ReadonlyMap<string, readonly string[]>;

const memo = new WeakMap<Lexicon, Known>();

/** Toutes les paires que le lexique permet de joindre, par mots repliés. */
export function knownJoins(lex: Lexicon): Known {
  const hit = memo.get(lex);
  if (hit) return hit;
  const out = new Map<string, string[]>();
  for (const [key, forms] of lex.compounds) {
    const [l, r] = key.split(' ');
    const sure = forms.length === 1 && SURE.some((re) => re.test(forms[0].replace('’', "'")));
    if (sure) out.set(key, [forms[0]]);
    else if (l.length > 1 && r.length > 1 && !TOOLS.has(l) && !TOOLS.has(r)) out.set(key, [...forms, forms[0].replace(/[-'’]/, ' ')]);
  }
  const solid = (line: string, each: boolean) => {
    const [pair, given] = line.split(' = ');
    const [l, r] = pair.split(' ');
    const w = given ?? l + r;
    // un mot élidé (lorsqu') se vérifie sous sa forme pleine
    if (!lex.has(/qu$/.test(w) ? w + 'e' : w)) return;
    out.set(fold(l) + ' ' + fold(r), each ? [w, l === 'd' ? "d'" + r : pair] : [w]);
  };
  for (const x of SOLID) solid(x, false);
  for (const x of SOLID_OR_NOT) solid(x, true);
  memo.set(lex, out);
  return out;
}

export interface JoinEx {
  /** Les deux mots repliés (« long temps »). */
  pair: string;
  /** Formes proposées, la forme jointe d'abord ; la forme séparée ensuite, si elle se lit aussi. */
  forms: readonly string[];
  n: number;
  /** Premier mot de la première occurrence. */
  w: number;
}

export interface JoinEval {
  sure: JoinEx[];
  sureN: number;
  /** Paires à trancher au cas par cas. */
  each: JoinEx[];
  eachN: number;
}

/**
 * Paires de mots voisins du texte que le lexique lie aujourd'hui.
 * @param forms forme de chaque forme d'origine une fois les règles passées (Analysis.finalForms)
 * @param existing règles déjà écrites : ce que leurs jonctions couvrent n'est pas proposé
 * @param done mots corrigés à la main : laissés de côté
 */
export function findJoins(doc: Doc, lex: Lexicon, forms: readonly string[], existing: readonly RuleDef[] = [], done?: ReadonlySet<number>): JoinEval {
  const known = knownJoins(lex);
  const firsts = new Set<string>();
  const seconds = new Set<string>();
  for (const k of known.keys()) {
    const i = k.indexOf(' ');
    firsts.add(k.slice(0, i));
    seconds.add(k.slice(i + 1));
  }
  const folded = forms.map(fold);
  const isL = folded.map((f) => firsts.has(f));
  const isR = folded.map((f) => seconds.has(f));
  const written = existing.filter((r) => r.kind === 'join' && !r.off).map((r) => compileRule(r, lex));

  const found = new Map<string, JoinEx>();
  const wf = doc.wordForm;
  for (let w = 0; w + 1 < wf.length; w++) {
    const a = wf[w];
    const b = wf[w + 1];
    if (!isL[a] || !isR[b] || doc.wordBlock[w] !== doc.wordBlock[w + 1]) continue;
    const pair = folded[a] + ' ' + folded[b];
    const to = known.get(pair);
    if (!to || done?.has(w) || done?.has(w + 1)) continue;
    const t = doc.wordToken[w];
    if (doc.wordToken[w + 1] !== t + 2) continue;
    const sep = doc.blocks[doc.wordBlock[w]].text.slice(doc.tokStart[t + 1], doc.tokStart[t + 2]);
    if (!JOINABLE.test(sep)) continue;
    // déjà liés comme aujourd'hui (peut-être)
    const link = /[-'’]/.exec(to[0])?.[0] ?? '';
    if (link && (link === '-' ? /^[-‐‑]$/ : /^['’]$/).test(sep)) continue;
    if (written.some((r) => r.join!(forms[a], forms[b], doc.forms[a], doc.forms[b], 0) !== null)) continue;
    const x = found.get(pair);
    if (x) x.n++;
    else found.set(pair, { pair, forms: to, n: 1, w });
  }
  const all = [...found.values()].sort((x, y) => y.n - x.n);
  const sure = all.filter((x) => x.forms.length === 1);
  const each = all.filter((x) => x.forms.length > 1);
  const sum = (xs: JoinEx[]) => xs.reduce((s, x) => s + x.n, 0);
  return { sure, sureN: sum(sure), each, eachN: sum(each) };
}

/** Paire telle qu'on l'écrit : « long temps », « d'avantage ». */
export const pairText = (x: JoinEx) => x.pair.replace(/^d /, "d'");

/** Règles à créer : une pour les formes sûres, une au cas par cas. */
export function joinRules(ev: JoinEval, keep: { sure: boolean; each: boolean }): Array<Omit<RuleDef, 'id' | 'prof'>> {
  const list = (xs: JoinEx[]) => xs.map((x) => pairText(x) + ' = ' + x.forms.join(' / ')).join('\n');
  const out: Array<Omit<RuleDef, 'id' | 'prof'>> = [];
  if (keep.sure && ev.sure.length) out.push({ kind: 'join', cat: 'Jonctions', name: 'Jonctions d’après le lexique', list: list(ev.sure) });
  if (keep.each && ev.each.length) out.push({ kind: 'join', cat: 'Jonctions', name: 'Jonctions à trancher', list: list(ev.each), choice: 'each' });
  return out;
}
