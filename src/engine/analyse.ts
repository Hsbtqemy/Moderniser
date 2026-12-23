/**
 * Analyse du texte pour proposer des règles — sans intelligence artificielle.
 *
 * On confronte les formes du texte au lexique du français moderne. Une
 * transformation du catalogue (ſ → s, u → v entre voyelles…) est évaluée sur
 * chaque forme distincte :
 *  - gain : la forme n'était pas reconnue, elle l'est après la transformation ;
 *  - perte : la forme est déjà un mot moderne, tel quel, accents compris, et
 *    la transformation la change (ces formes deviennent des exceptions proposées) ;
 *  - autre : la forme change sans devenir reconnue.
 * « Reconnue » : le lexique la contient, ou contient une forme qui n'en diffère
 * que par les accents (la règle d'accents, placée en dernier, s'en chargera).
 *
 * Les transformations sont de vraies règles (RuleDef), évaluées avec le moteur :
 * ce qui est mesuré est exactement ce que la règle créée proposera. Elles
 * s'enchaînent dans l'ordre du catalogue, après les règles déjà écrites : chaque
 * proposition est mesurée sur le texte tel que les précédentes l'auront laissé.
 * L'expert décide de tout ; rien n'est appliqué au texte.
 */

import type { Doc } from './text';
import { compileRule, formsOf, type CompiledRule, type RuleDef } from './rules';
import { OLD_CHARS, type Lexicon } from './lexicon';

export type Step = 'car' | 'ramistes' | 'graphie' | 'accents' | 'jonctions';

export const STEPS: Array<{ id: Step; title: string; intro: string }> = [
  { id: 'car', title: 'Caractères', intro: 'Caractères anciens trouvés dans le texte.' },
  { id: 'ramistes', title: 'Lettres u/v et i/j', intro: 'Avant la distinction moderne, u et v, i et j s’employaient l’un pour l’autre.' },
  { id: 'graphie', title: 'Graphies', intro: 'Graphies anciennes fréquentes.' },
  { id: 'accents', title: 'Accents', intro: 'Les accents d’après le lexique.' },
  { id: 'jonctions', title: 'Jonctions', intro: 'Mots séparés dans le texte, liés aujourd’hui.' },
];

type Spec = Omit<RuleDef, 'id' | 'prof'>;

export interface CatalogEntry {
  id: string;
  step: Step;
  title: string;
  note?: string;
  /** Versions possibles : la première est la plus large ; chacune est une ou plusieurs règles. */
  versions: Array<{ label: string; rules: Spec[] }>;
}

const R = (cat: string, from: string, to: string, more: Partial<Spec> = {}): Spec => ({ kind: 'sub', cat, from, to, ...more });
const LR = 'Lettres ramistes et s long';

/** Transformations proposées. Rien n'y est propre à une époque : seule compte la présence dans le texte. */
export const CATALOG: CatalogEntry[] = [
  { id: 's-long', step: 'car', title: 's long', versions: [{ label: 'ſ → s', rules: [R(LR, 'ſ', 's', { ex: [{ a: 'eſt', b: 'est' }] })] }] },
  { id: 'st-lig', step: 'car', title: 'Ligature ſt', versions: [{ label: 'ﬅ → st', rules: [R(LR, 'ﬅ', 'st')] }] },
  { id: 'lig-f', step: 'car', title: 'Ligatures typographiques', versions: [{ label: 'ﬁ ﬂ ﬀ → fi fl ff', rules: [R('Graphie', 'ﬁ', 'fi'), R('Graphie', 'ﬂ', 'fl'), R('Graphie', 'ﬀ', 'ff')] }] },
  { id: 'r-rot', step: 'car', title: 'r rond', versions: [{ label: 'ꝛ → r', rules: [R('Graphie', 'ꝛ', 'r')] }] },
  { id: 'amp', step: 'car', title: 'Esperluette', versions: [{ label: '& → et (mot seul)', rules: [R('Abréviations', '&', 'et', { pos: 'word' })] }] },
  {
    id: 'tilde',
    step: 'car',
    title: 'Voyelles surmontées d’un tilde ou d’un trait (nasales abrégées)',
    note: 'La lettre omise est n ou m (m devant p et b) : chaque mot attend votre choix. Seules les voyelles présentes dans le texte donnent une règle.',
    versions: [
      {
        label: 'ã õ ẽ ĩ ũ, ā ō ē ī ū → an/am, on/om…',
        rules: [...'aoeiu'].flatMap((v) => {
          const t = { a: 'ã', o: 'õ', e: 'ẽ', i: 'ĩ', u: 'ũ' }[v]!;
          const m = { a: 'ā', o: 'ō', e: 'ē', i: 'ī', u: 'ū' }[v]!;
          return [R('Abréviations', t, v + 'n / ' + v + 'm', { choice: 'each' }), R('Abréviations', m, v + 'n / ' + v + 'm', { choice: 'each' })];
        }),
      },
    ],
  },
  { id: 'uv-mid', step: 'ramistes', title: 'u entre deux voyelles', versions: [{ label: 'u → v entre voyelles', rules: [R(LR, 'u', 'v', { before: 'v', after: 'v', ex: [{ a: 'auoir', b: 'avoir' }] })] }] },
  {
    id: 'vu-start',
    step: 'ramistes',
    title: 'v en début de mot devant consonne',
    versions: [
      { label: 'vn, vs, vt, vl → un, us, ut, ul en début de mot', rules: [R(LR, 'vn', 'un', { pos: 'start', ex: [{ a: 'vn', b: 'un' }] }), R(LR, 'vs', 'us', { pos: 'start' }), R(LR, 'vt', 'ut', { pos: 'start' }), R(LR, 'vl', 'ul', { pos: 'start' })] },
      { label: 'v → u en début de mot, devant toute consonne', rules: [R(LR, 'v', 'u', { pos: 'start', after: 'c', ex: [{ a: 'vn', b: 'un' }] })] },
    ],
  },
  { id: 'uv-start', step: 'ramistes', title: 'u en début de mot devant voyelle', versions: [{ label: 'u → v en début de mot, devant voyelle', rules: [R(LR, 'u', 'v', { pos: 'start', after: 'v' })] }] },
  { id: 'ij-start', step: 'ramistes', title: 'i en début de mot devant voyelle', versions: [{ label: 'i → j en début de mot, devant voyelle', rules: [R(LR, 'i', 'j', { pos: 'start', after: 'v', ex: [{ a: 'iamais', b: 'jamais' }] })] }] },
  { id: 'y-end', step: 'graphie', title: 'y final', versions: [{ label: 'y → i en fin de mot', rules: [R('Graphie', 'y', 'i', { pos: 'end' })] }] },
  {
    id: 's-muet',
    step: 'graphie',
    title: 's muet devant consonne',
    note: 'Le s disparaît ; l’accent (estre → être, escrit → écrit) vient ensuite de la règle d’accents.',
    versions: [
      { label: 'es devant consonne → e', rules: [R('Graphie', 'es', 'e', { after: 'c' })] },
      { label: 's après voyelle, devant consonne → supprimé', rules: [R('Graphie', 's', '', { before: 'v', after: 'c' })] },
    ],
  },
  {
    id: 'oi-ai',
    step: 'graphie',
    title: 'oi prononcé ai',
    versions: [
      { label: 'terminaisons -oit, -oient, -ois → -ait, -aient, -ais', rules: [R('Morphologie', 'oit', 'ait', { pos: 'end' }), R('Morphologie', 'oient', 'aient', { pos: 'end' }), R('Morphologie', 'ois', 'ais', { pos: 'end' })] },
      { label: 'oi → ai partout', rules: [R('Graphie', 'oi', 'ai')] },
    ],
  },
  { id: 'ict', step: 'graphie', title: 'c muet de -ict', versions: [{ label: 'ict → it', rules: [R('Graphie', 'ict', 'it')] }] },
  { id: 'sc', step: 'graphie', title: 'sç', versions: [{ label: 'sç → s', rules: [R('Graphie', 'sç', 's')] }] },
  { id: 'z-end', step: 'graphie', title: 'z final', note: 'Les participes et pluriels en -ez (qualitez) deviennent -es, accentué ensuite.', versions: [{ label: 'z → s en fin de mot', rules: [R('Graphie', 'z', 's', { pos: 'end' })] }] },
  { id: 'accents', step: 'accents', title: 'Accents d’après le lexique', versions: [{ label: 'Accents du lexique, au choix mot par mot', rules: [{ kind: 'lex', cat: 'Accents', choice: 'each' }] }] },
];

/** Lettres et signes que le français moderne emploie : le reste est signalé. */
const MODERN = /[a-zàâäçéèêëîïôöùûüÿœæ'’-]/;
const OLD = OLD_CHARS;

export interface FormEx {
  /** Forme d'origine. */
  orig: string;
  /** Forme au moment où la règle s'applique, et après. */
  from: string;
  to: string;
  n: number;
  /** Un mot du texte, pour montrer le contexte. */
  w: number;
}

export interface Eval {
  /** Formes changées (et occurrences) par cette version. */
  touched: number;
  touchedN: number;
  gains: FormEx[];
  gainN: number;
  losses: FormEx[];
  lossN: number;
  others: number;
  /** Formes changées sans devenir reconnues : parfois rattrapées plus loin, parfois abîmées (vray → uray). */
  othersEx: FormEx[];
  /** Pour chaque règle de la version, nombre de formes qu'elle change. */
  perRule: number[];
  /** Pour chaque règle de la version : une règle identique est-elle déjà écrite ? */
  exists: boolean[];
}

export interface CharCount {
  c: string;
  n: number;
  /** Un mot qui le contient. */
  w: number;
  /** Le catalogue en traite-t-il ? */
  handled: boolean;
}

export interface Analysis {
  /** Formes distinctes et mots du texte. */
  forms: number;
  words: number;
  /** Mots corrigés à la main, laissés de côté. */
  manual: number;
  /** Formes non reconnues au départ (après les règles déjà écrites). */
  unknown: number;
  chars: CharCount[];
  /** Évaluation de chaque version de chaque entrée : evals[id][version]. */
  evals: Map<string, Eval[]>;
  /** Formes toujours non reconnues après les propositions retenues. */
  remaining: FormEx[];
  /** Forme de chaque forme d'origine (par numéro) après les propositions retenues. */
  finalForms: string[];
  /** Entrées déjà couvertes par une règle existante. */
  present: Set<string>;
}

export interface Selection {
  /** Entrée retenue → version choisie. */
  chosen: Map<string, number>;
  /** Entrée → formes à mettre en exception (formes « from » en minuscules). */
  exc: Map<string, Set<string>>;
}

const sameSub = (a: RuleDef | Spec, b: Spec) =>
  a.kind === b.kind && (a.kind === 'lex' || ((a.from ?? '') === (b.from ?? '') && (a.to ?? '') === (b.to ?? '') && (a.pos ?? 'any') === (b.pos ?? 'any') && (a.before ?? 'any') === (b.before ?? 'any') && (a.after ?? 'any') === (b.after ?? 'any')));

interface Base {
  doc: Doc;
  lex: Lexicon;
  preKey: string;
  done: ReadonlySet<number> | undefined;
  ids: number[];
  count: Int32Array;
  firstW: Int32Array;
  chars: CharCount[];
  cur0: string[];
  unknown: number;
  known: (x: string) => boolean;
  exact: (x: string) => boolean;
}

/**
 * Mémoire de l'analyse, d'un appel à l'autre : quand l'expert change une
 * réponse, seules les propositions placées après sont recalculées.
 */
export interface AnalysisCache {
  base?: Base;
  /** Pour chaque entrée du catalogue : réponses des entrées précédentes, état du texte avant elle, évaluations. */
  keys: string[];
  curs: string[][];
  evs: Eval[][];
}

export const newCache = (): AnalysisCache => ({ keys: [], curs: [], evs: [] });

function makeBase(doc: Doc, lex: Lexicon, existing: readonly RuleDef[], preKey: string, catalog: CatalogEntry[], done: ReadonlySet<number> | undefined): Base {
  // formes distinctes, leurs occurrences, un mot de chacune ; les mots corrigés à la main sont laissés de côté :
  // aucune règle n'y touchera plus (la main l'emporte)
  const nForms = doc.forms.length;
  const count = new Int32Array(nForms);
  const firstW = new Int32Array(nForms).fill(-1);
  for (let w = 0; w < doc.wordForm.length; w++) {
    if (done?.has(w)) continue;
    const f = doc.wordForm[w];
    count[f]++;
    if (firstW[f] < 0) firstW[f] = w;
  }
  const ids: number[] = [];
  // « & » se traite comme un mot, sans être une lettre
  for (let f = 0; f < nForms; f++) if (count[f] && /[\p{L}&]/u.test(doc.forms[f])) ids.push(f);

  const memo = new Map<string, boolean>();
  const known = (x: string) => {
    // accents composés ou décomposés (e + accent combinant) : même mot
    const k = x.normalize('NFC').toLowerCase();
    let v = memo.get(k);
    if (v === undefined) {
      // un mot qui garde un caractère ancien (ſ, õ…) n'est jamais reconnu, même si sa clé sans accents l'est
      v = OLD.test(k) ? false : lex.has(k) || lex.variants(k).length > 0;
      memo.set(k, v);
    }
    return v;
  };

  /** La forme existe telle quelle, accents compris : un mot déjà moderne. */
  const exact = (x: string) => {
    const k = x.normalize('NFC').toLowerCase();
    return !OLD.test(k) && lex.has(k);
  };

  // caractères hors de l'usage moderne
  const handledChars = new Set<string>();
  for (const e of catalog) if (e.step === 'car') for (const v of e.versions) for (const r of v.rules) if (r.from) for (const c of r.from) handledChars.add(c);
  const chars = new Map<string, CharCount>();
  for (const f of ids) {
    for (const c of doc.forms[f].normalize('NFC')) {
      if (MODERN.test(c.toLowerCase())) continue;
      const x = chars.get(c);
      if (x) x.n += count[f];
      else chars.set(c, { c, n: count[f], w: firstW[f], handled: handledChars.has(c) });
    }
  }

  // état de départ : les règles déjà écrites, dans l'ordre (sans la règle d'accents)
  const pre = existing.filter((r) => !r.off && r.kind !== 'lex').map((r) => compileRule(r, lex));
  const cur0 = ids.map((f) => {
    let s = doc.forms[f];
    for (const c of pre) s = c.fn(s, doc.forms[f], 0);
    return s;
  });
  let unknown = 0;
  for (const s of cur0) if (!known(s)) unknown++;
  return { doc, lex, preKey, done, ids, count, firstW, chars: [...chars.values()].sort((a, b) => b.n - a.n), cur0, unknown, known, exact };
}

/**
 * Analyse le texte.
 * @param existing règles déjà écrites (appliquées d'abord, sauf la règle d'accents)
 * @param cache mémoire d'un appel à l'autre (facultative)
 * @param done mots corrigés à la main : laissés de côté (facultatif)
 */
export function analyse(
  doc: Doc,
  lex: Lexicon,
  existing: readonly RuleDef[],
  sel: Selection,
  catalog: CatalogEntry[] = CATALOG,
  cache: AnalysisCache = newCache(),
  done?: ReadonlySet<number>,
): Analysis {
  const preKey = JSON.stringify(existing.filter((r) => !r.off));
  if (!cache.base || cache.base.doc !== doc || cache.base.lex !== lex || cache.base.preKey !== preKey || cache.base.done !== done) {
    cache.base = makeBase(doc, lex, existing, preKey, catalog, done);
    cache.keys = [];
    cache.curs = [];
    cache.evs = [];
  }
  const { ids, count, firstW, known, exact } = cache.base;
  let cur = cache.base.cur0;

  const present = new Set<string>();
  const evals = new Map<string, Eval[]>();
  const step = (rules: CompiledRule[], s: string, orig: string): string => {
    for (const c of rules) {
      const fs = formsOf(c, s, orig);
      s = fs.find((x) => x !== s && known(x)) ?? fs[0];
    }
    return s;
  };

  let key = '';
  catalog.forEach((entry, idx) => {
    let ev: Eval[];
    if (cache.keys[idx] === key && cache.curs[idx] === cur) ev = cache.evs[idx];
    else {
      ev = entry.versions.map((v) => {
        const comp = v.rules.map((sp, k) => compileRule({ ...sp, id: entry.id + k }, lex));
        const e: Eval = { touched: 0, touchedN: 0, gains: [], gainN: 0, losses: [], lossN: 0, others: 0, othersEx: [], perRule: comp.map(() => 0), exists: [] };
        for (let i = 0; i < ids.length; i++) {
          const s = cur[i];
          const f = ids[i];
          let out = s;
          if (entry.step === 'accents') {
            const nfc = s.normalize('NFC');
            if (lex.has(nfc)) continue;
            out = lex.variants(nfc)[0] ?? s;
            if (out !== s) e.perRule[0]++;
          } else
            comp.forEach((c, k) => {
              const next = step([c], out, doc.forms[f]);
              if (next !== out) e.perRule[k]++;
              out = next;
            });
          if (out === s) continue;
          e.touched++;
          e.touchedN += count[f];
          const x = { orig: doc.forms[f], from: s, to: out, n: count[f], w: firstW[f] };
          // une perte : un mot déjà moderne, tel quel, que la règle changerait (« esté », à moderniser, n'en est pas une),
          // ou un mot moderne à ses accents près que la règle rendrait méconnaissable (predictions → preditions)
          if (entry.step !== 'accents' && (exact(s) || (known(s) && !known(out)))) {
            e.losses.push(x);
            e.lossN += count[f];
          } else if (known(out)) {
            e.gains.push(x);
            e.gainN += count[f];
          } else {
            e.others++;
            e.othersEx.push(x);
          }
        }
        e.gains.sort((a, b) => b.n - a.n);
        e.losses.sort((a, b) => b.n - a.n);
        e.othersEx.sort((a, b) => b.n - a.n);
        e.othersEx.length = Math.min(e.othersEx.length, 12);
        return e;
      });
      cache.keys[idx] = key;
      cache.curs[idx] = cur;
      cache.evs[idx] = ev;
      // les entrées suivantes sont à recalculer
      cache.keys.length = idx + 1;
    }
    // règles déjà écrites : appliquées d'emblée (elles ne touchent alors plus rien) ; l'entrée est « déjà là »
    // si l'une de ses versions n'a plus rien à proposer que ces règles-là
    const has = (sp: Spec) => existing.some((r) => !r.off && sameSub(r, sp));
    for (const [k, v] of entry.versions.entries()) ev[k].exists = v.rules.map(has);
    const isPresent =
      entry.step === 'accents'
        ? existing.some((r) => !r.off && r.kind === 'lex')
        : ev.some((e) => e.exists.some(Boolean) && e.exists.every((x, j) => x || e.perRule[j] === 0));
    if (isPresent) present.add(entry.id);
    evals.set(entry.id, ev);

    // si l'entrée est retenue, le texte avance : les suivantes sont mesurées après elle
    const vi = isPresent ? undefined : sel.chosen.get(entry.id);
    const exc = sel.exc.get(entry.id) ?? new Set<string>();
    key += '|' + entry.id + ':' + (vi ?? '-') + ':' + [...exc].sort().join(',');
    if (vi !== undefined && entry.step !== 'accents') {
      // état suivant : réutilisé tel quel si la réponse n'a pas changé
      const nextKey = key;
      if (cache.keys[idx + 1] === nextKey && cache.curs[idx + 1]) cur = cache.curs[idx + 1];
      else {
        const comp = entry.versions[vi].rules.map((sp, k) => compileRule({ ...sp, id: entry.id + k }, lex));
        cur = cur.map((s, i) => (exc.has(s.toLowerCase()) ? s : step(comp, s, doc.forms[ids[i]])));
      }
    }
  });

  const remaining: FormEx[] = [];
  for (let i = 0; i < ids.length; i++) {
    if (known(cur[i])) continue;
    const f = ids[i];
    remaining.push({ orig: doc.forms[f], from: cur[i], to: cur[i], n: count[f], w: firstW[f] });
  }
  remaining.sort((a, b) => b.n - a.n);

  const finalForms = doc.forms.slice();
  ids.forEach((f, i) => (finalForms[f] = cur[i]));

  return { finalForms, forms: ids.length, words: doc.wordForm.length, manual: done?.size ?? 0, unknown: cache.base.unknown, chars: cache.base.chars, evals, remaining, present };
}

/**
 * Une proposition mérite-t-elle d'être retenue d'office ? Les formes abîmées
 * sont des mots déjà modernes : elles deviennent des exceptions. On retient
 * donc ce qui gagne des formes, tant que les exceptions ne sont pas plus de
 * deux fois plus nombreuses que les formes gagnées.
 */
export function worthIt(e: Eval): boolean {
  return e.gains.length > 0 && e.losses.length <= 2 * e.gains.length;
}

/** Version conseillée : le meilleur bilan (gains moins pertes, en occurrences). */
export function bestVersion(evs: Eval[]): number {
  let best = 0;
  for (let i = 1; i < evs.length; i++) if (evs[i].gainN - evs[i].lossN > evs[best].gainN - evs[best].lossN) best = i;
  return best;
}

/**
 * Règles à créer pour la sélection : une par règle de la version choisie, avec
 * exceptions, un exemple et un contre-exemple tirés du texte.
 */
export function rulesFor(an: Analysis, sel: Selection, catalog: CatalogEntry[] = CATALOG): Spec[] {
  const out: Spec[] = [];
  for (const entry of catalog) {
    const vi = sel.chosen.get(entry.id);
    if (vi === undefined || an.present.has(entry.id)) continue;
    const ev = an.evals.get(entry.id)?.[vi];
    const exc = [...(sel.exc.get(entry.id) ?? [])];
    entry.versions[vi].rules.forEach((sp, k) => {
      // une règle qui ne touche aucun mot du texte, ou qui est déjà écrite, n'est pas créée
      if (ev && (!ev.perRule[k] || ev.exists[k])) return;
      const r: Spec = { ...sp };
      const c = compileRule({ ...sp, id: 'x' });
      // exceptions : seulement les formes que cette règle-ci changerait
      const mine = r.kind === 'sub' ? exc.filter((f) => formsOf(c, f, f).some((x) => x !== f)) : exc;
      if (mine.length) r.exc = mine;
      if (ev && r.kind === 'sub') {
        const g = ev.gains.find((x) => formsOf(c, x.from, x.from).includes(x.to));
        if (g && !(r.ex ?? []).some((e) => e.a === g.from)) r.ex = [...(r.ex ?? []), { a: g.from, b: g.to }].slice(-2);
        const l = ev.losses.find((x) => mine.includes(x.from.toLowerCase()) && formsOf(c, x.from, x.from).some((f) => f !== x.from));
        if (l) r.cex = [l.from];
      }
      out.push(r);
    });
  }
  return out;
}
