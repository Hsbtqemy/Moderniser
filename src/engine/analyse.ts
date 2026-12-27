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
import { compileRule, formsOf, samePart, subParts, type CompiledRule, type RuleDef } from './rules';
import { FALSE_FRIENDS, isKnownWord, OLD_CHARS, type Lexicon } from './lexicon';
import { hidesElision } from './splits';

export type Step = 'car' | 'ramistes' | 'graphie' | 'accents' | 'jonctions';

export const STEPS: Array<{ id: Step; title: string }> = [
  { id: 'car', title: 'Caractères' },
  { id: 'ramistes', title: 'Lettres u/v et i/j' },
  { id: 'graphie', title: 'Graphies' },
  { id: 'accents', title: 'Accents' },
  { id: 'jonctions', title: 'Mots à lier ou à couper' },
];

type Spec = Omit<RuleDef, 'id' | 'prof'>;

export interface CatalogEntry {
  id: string;
  step: Step;
  title: string;
  /** Versions possibles ; chacune est une ou plusieurs règles. */
  versions: Array<{ label: string; rules: Spec[] }>;
  /** Le lexique n'y suffit pas (« deus → dus » pour « deux ») : jamais retenue d'office. */
  ask?: boolean;
  /** Touche beaucoup de mots modernes, tous connus du lexique (« est », « reste ») : retenue d'office malgré leur nombre. */
  wide?: boolean;
  /** Ne porte que sur les formes élidées (« i' » : « i'ay »), pas sur les mêmes lettres ailleurs (« I », chiffre romain). */
  elided?: boolean;
  /** Règles tirées des formes du texte, au lieu de celles de la version. */
  build?: (forms: readonly BuildForm[], lex: Lexicon) => Spec[];
}

/** Forme du texte donnée à `build` : telle que les propositions précédentes la laissent. */
export interface BuildForm {
  form: string;
  known: boolean;
  /** Jamais en minuscules dans le texte : sans doute un nom propre. */
  name: boolean;
}

const R = (cat: string, from: string, to: string, more: Partial<Spec> = {}): Spec => ({ kind: 'sub', cat, from, to, ...more });
const LR = 'Lettres ramistes et s long';
/** Remplacements d'une même position : « voi → vois ». */
const RS = (cat: string, pairs: string, more: Partial<Spec> = {}): Spec[] =>
  pairs.split(' ').map((p) => {
    const [from, to] = p.split('=');
    return R(cat, from, to, more);
  });

/** Consonnes qui se doublaient, ou non, autrement qu'aujourd'hui. */
const DOUBLED = /[bcdfglmnprst]/;

/**
 * Formes inconnues à une consonne double près : « fidelle → fidèle », « couroux → courroux ». Une règle de lettres
 * abîmerait trop de mots : on en fait une liste, tirée du texte. Plusieurs lectures possibles : au choix.
 */
function doubleList(forms: readonly BuildForm[], lex: Lexicon): Spec[] {
  const lines = new Map<string, string>();
  let each = false;
  for (const { form, known, name } of forms) {
    const k = lower(form);
    if (known || name || k.length < 4 || lines.has(k)) continue;
    const found = new Set<string>();
    for (let i = 1; i < k.length; i++) {
      if (!DOUBLED.test(k[i])) continue;
      const c = k[i] === k[i - 1] ? k.slice(0, i) + k.slice(i + 1) : k[i] !== k[i + 1] && i < k.length - 1 ? k.slice(0, i) + k[i] + k.slice(i) : null;
      if (c && isKnownWord(lex, c)) for (const x of lex.has(c) ? [c] : lex.variants(c)) found.add(x);
    }
    if (!found.size) continue;
    if (found.size > 1) each = true;
    lines.set(k, k + ' = ' + [...found].slice(0, 4).join(' / '));
  }
  if (!lines.size) return [];
  return [{ kind: 'list', cat: 'Graphie', name: 'Consonnes doubles ou simples', list: [...lines.values()].join('\n'), ...(each && { choice: 'each' as const }) }];
}

/** Petits mots que le lexique ne connaît pas, et qu'aucune règle de lettres n'atteint. */
const SMALL_WORDS = `avecque = avec
avecques = avec
auecque = avec
auecques = avec
aveque = avec
aveques = avec
encores = encore
donques = donc
doncques = donc
gueres = guère
neantmoins = néanmoins
tousiours = toujours
desia = déjà
tems = temps
longtems = longtemps
païs = pays
vuide = vide
vuides = vides
vuider = vider
aage = âge
aages = âges
treuve = trouve
treuves = trouves
treuvent = trouvent
treuver = trouver
piez = pieds
assés = assez
cheute = chute
subjet = sujet
subjets = sujets
ayeux = aïeux`;

/** Transformations proposées. Rien n'y est propre à une époque : seule compte la présence dans le texte. */
export const CATALOG: CatalogEntry[] = [
  { id: 's-long', step: 'car', title: 's long', versions: [{ label: 'ſ → s', rules: [R(LR, 'ſ', 's', { ex: [{ a: 'eſt', b: 'est' }] })] }] },
  { id: 'eszett', step: 'car', title: 'ß', versions: [{ label: 'ß → ss', rules: [R(LR, 'ß', 'ss')] }] },
  { id: 'st-lig', step: 'car', title: 'Ligature ſt', versions: [{ label: 'ﬅ → st', rules: [R(LR, 'ﬅ', 'st')] }] },
  { id: 'lig-f', step: 'car', title: 'Ligatures typographiques', versions: [{ label: 'ﬁ ﬂ ﬀ → fi fl ff', rules: [R('Graphie', 'ﬁ', 'fi'), R('Graphie', 'ﬂ', 'fl'), R('Graphie', 'ﬀ', 'ff')] }] },
  { id: 'r-rot', step: 'car', title: 'r rond', versions: [{ label: 'ꝛ → r', rules: [R('Graphie', 'ꝛ', 'r')] }] },
  { id: 'amp', step: 'car', title: 'Esperluette', versions: [{ label: '&, &c → et, etc (mot seul)', rules: [R('Abréviations', '&', 'et', { pos: 'word' }), R('Abréviations', '&c', 'etc', { pos: 'word' })] }] },
  { id: 'tiron', step: 'car', title: 'Et tironien', versions: [{ label: '⁊, ⁊c → et, etc (mot seul)', rules: [R('Abréviations', '⁊', 'et', { pos: 'word' }), R('Abréviations', '⁊c', 'etc', { pos: 'word' })] }] },
  {
    id: 'abrev',
    step: 'car',
    title: 'Lettres abrégées',
    versions: [
      {
        label: 'ꝑ ꝓ p̃ ꝯ ꝰ q̃ qͥ → par/per, pro, pre, con/com, us, que, qui',
        rules: [
          R('Abréviations', 'ꝑ', 'par / per', { choice: 'each' }),
          R('Abréviations', 'ꝓ', 'pro'),
          R('Abréviations', 'p̃', 'pre'),
          R('Abréviations', 'ꝯ', 'con / com', { choice: 'each' }),
          R('Abréviations', 'ꝰ', 'us'),
          R('Abréviations', 'q̃', 'que'),
          R('Abréviations', 'qͥ', 'qui'),
        ],
      },
    ],
  },
  {
    id: 'tilde',
    step: 'car',
    title: 'Voyelles surmontées d’un tilde ou d’un trait',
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
  {
    id: 'i-apos',
    step: 'ramistes',
    title: 'i devant une apostrophe',
    elided: true,
    versions: [{ label: 'i’ → j’, auiourd’ → aujourd’', rules: RS(LR, 'i=j I=J auiourd=aujourd Auiourd=Aujourd', { pos: 'word', cs: 'exact' }) }],
  },
  {
    id: 'e-trema',
    step: 'ramistes',
    title: 'uë final',
    versions: [{ label: 'euë, eüe → ue après consonne ; uë, üe → ue', rules: [...RS('Graphie', 'euë=ue euës=ues eüe=ue eües=ues', { pos: 'end', before: 'c' }), ...RS('Graphie', 'uë=ue uës=ues üe=ue ües=ues', { pos: 'end' })] }],
  },
  { id: 'uu', step: 'ramistes', title: 'uu après voyelle', versions: [{ label: 'uu → uv devant voyelle ; uur → uvr', rules: [R(LR, 'uu', 'uv', { before: 'v', after: 'v', ex: [{ a: 'trouuer', b: 'trouver' }] }), R(LR, 'uur', 'uvr', { before: 'v', after: 'v' })] }] },
  { id: 'uv-mid', step: 'ramistes', title: 'u entre deux voyelles', versions: [{ label: 'u → v entre voyelles', rules: [R(LR, 'u', 'v', { before: 'v', after: 'v', ex: [{ a: 'auoir', b: 'avoir' }] })] }] },
  {
    id: 'uv-r',
    step: 'ramistes',
    title: 'u devant r',
    versions: [
      { label: 'iur → ivr devant voyelle', rules: [R(LR, 'iur', 'ivr', { after: 'v' })] },
      { label: 'ur → vr entre voyelles', rules: [R(LR, 'ur', 'vr', { before: 'v', after: 'v' })] },
    ],
  },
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
  { id: 'ij-mid', step: 'ramistes', title: 'i entre deux voyelles', versions: [{ label: 'i → j entre voyelles', rules: [R(LR, 'i', 'j', { before: 'v', after: 'v' })] }] },
  { id: 'ij-cons', step: 'ramistes', title: 'i après consonne', versions: [{ label: 'niu, diu, dio, obi, ubi → nju, dju, djo, obj, ubj', rules: [R(LR, 'niu', 'nju'), R(LR, 'diu', 'dju'), R(LR, 'dio', 'djo'), R(LR, 'obi', 'obj', { after: 'v' }), R(LR, 'ubi', 'ubj', { after: 'v' })] }] },
  { id: 'oye', step: 'graphie', title: 'Terminaisons -oye et -aye', wide: true, versions: [{ label: 'oye, aye, oyent, ayent → oie, aie, oient, aient en fin de mot', rules: RS('Graphie', 'oye=oie oyes=oies oyent=oient aye=aie ayes=aies ayent=aient', { pos: 'end' }) }] },
  {
    id: 'y-end',
    step: 'graphie',
    title: 'y',
    versions: [
      { label: 'y → i en fin de mot', rules: [R('Graphie', 'y', 'i', { pos: 'end' })] },
      { label: 'y → i en fin de mot, en début de mot et après voyelle devant consonne', rules: [R('Graphie', 'y', 'i', { pos: 'end' }), R('Graphie', 'y', 'i', { pos: 'start', after: 'c' }), R('Graphie', 'y', 'i', { before: 'v', after: 'c' })] },
      { label: 'y → i partout', rules: [R('Graphie', 'y', 'i')] },
    ],
  },
  // après l'y : « luy » est devenu « lui », que le lexique protège
  { id: 'uv-cons', step: 'ramistes', title: 'u après consonne', versions: [{ label: 'nu, ru, lu, du → nv, rv, lv, dv devant voyelle', rules: [...'nrld'].map((c) => R(LR, c + 'u', c + 'v', { after: 'v' })) }] },
  // après l'y : « voy » est devenu « voi »
  {
    id: 'je-s',
    step: 'graphie',
    title: 'Première personne sans s',
    versions: [{ label: 'voy, croi, sçay… → vois, crois, sais', rules: RS('Morphologie', 'voy=vois voi=vois croy=crois croi=crois doy=dois doi=dois dy=dis di=dis fay=fais fai=fais connoy=connais connoi=connais cognoy=connais cognoi=connais reçoy=reçois reçoi=reçois vay=vais vai=vais suy=suis sui=suis sçay=sais sçai=sais say=sais sai=sais vien=viens revien=reviens', { pos: 'word' }) }],
  },
  // pas « ss » : aussi, assez
  {
    id: 's-muet',
    step: 'graphie',
    title: 's muet devant consonne',
    wide: true,
    versions: [{ label: 's après voyelle, devant une autre consonne → supprimé ; monstr- → montr-', rules: [...[...'tmnlpcgbdqfvrj'].map((c) => R('Graphie', 's' + c, c, { before: 'v' })), R('Graphie', 'monstr', 'montr')] }],
  },
  // avant les terminaisons : sinon « oi → ai partout » paraît meilleur, et l'emporte
  { id: 'oi-mid', step: 'graphie', title: 'oi prononcé ai, dans le mot', versions: [{ label: 'connoiss-, paroiss-, foibl-, roid-, monnoi- → connaiss-, paraiss-, faibl-, raid-, monnai-', rules: [...RS('Graphie', 'noiss=naiss paroiss=paraiss monnoi=monnai'), ...RS('Graphie', 'foibl=faibl affoibl=affaibl roid=raid', { pos: 'start' })] }] },
  {
    id: 'oi-ai',
    step: 'graphie',
    title: 'oi prononcé ai',
    versions: [
      {
        label: 'terminaisons -oit, -oient, -ois → -ait, -aient, -ais ; -noître, -paroître → -naître, -paraître',
        rules: [
          R('Morphologie', 'oit', 'ait', { pos: 'end' }),
          R('Morphologie', 'oient', 'aient', { pos: 'end' }),
          R('Morphologie', 'ois', 'ais', { pos: 'end' }),
          // pas « oître » seul : croître, cloître
          ...['oître', 'oitre', 'oistre'].flatMap((x) => ['n', 'par'].map((k) => R('Morphologie', k + x, k + 'aître', { pos: 'end' }))),
        ],
      },
      { label: 'oi → ai partout', rules: [R('Graphie', 'oi', 'ai')] },
    ],
  },
  {
    id: 'ict',
    step: 'graphie',
    title: 'c muet devant t',
    versions: [
      { label: 'ict → it', rules: [R('Graphie', 'ict', 'it')] },
      { label: 'ict, nct → it, nt ; ct, cts → t, ts en fin de mot', rules: [R('Graphie', 'ict', 'it'), R('Graphie', 'nct', 'nt'), R('Graphie', 'ct', 't', { pos: 'end' }), R('Graphie', 'cts', 'ts', { pos: 'end' })] },
      { label: 'ct → t partout', rules: [R('Graphie', 'ct', 't')] },
    ],
  },
  {
    id: 'l-muet',
    step: 'graphie',
    title: 'l muet devant consonne',
    versions: [
      { label: 'aul, eul → au, eu devant consonne', rules: [R('Graphie', 'aul', 'au', { after: 'c' }), R('Graphie', 'eul', 'eu', { after: 'c' })] },
      { label: 'aul, eul, oul → au, eu, ou devant consonne', rules: [R('Graphie', 'aul', 'au', { after: 'c' }), R('Graphie', 'eul', 'eu', { after: 'c' }), R('Graphie', 'oul', 'ou', { after: 'c' })] },
    ],
  },
  {
    id: 'bp-muet',
    step: 'graphie',
    title: 'b et p muets',
    versions: [
      {
        label: 'bt, bv, pv, cript → t, v, v, crit ; bs, bz → s en fin de mot',
        rules: [R('Graphie', 'bt', 't'), R('Graphie', 'bv', 'v'), R('Graphie', 'pv', 'v'), R('Graphie', 'cript', 'crit'), R('Graphie', 'bs', 's', { pos: 'end' }), R('Graphie', 'bz', 's', { pos: 'end' })],
      },
    ],
  },
  { id: 'adv', step: 'graphie', title: 'd muet de adv-', versions: [{ label: 'adv → av', rules: [R('Graphie', 'adv', 'av')] }] },
  { id: 'cq', step: 'graphie', title: 'c muet devant qu', versions: [{ label: 'cq → q', rules: [R('Graphie', 'cq', 'q')] }] },
  { id: 'sc', step: 'graphie', title: 'sç, sc de savoir', versions: [{ label: 'sç → s ; sca, sceu → sa, seu en début de mot', rules: [R('Graphie', 'sç', 's'), R('Graphie', 'sca', 'sa', { pos: 'start' }), R('Graphie', 'sceu', 'seu', { pos: 'start' })] }] },
  { id: 'auth', step: 'graphie', title: 'h muet de auth-', versions: [{ label: 'auth → aut', rules: [R('Graphie', 'auth', 'aut')] }] },
  { id: 'hab', step: 'graphie', title: 'h muet de hab-', versions: [{ label: 'hab → ab en début de mot', rules: [R('Graphie', 'hab', 'ab', { pos: 'start' })] }] },
  { id: 'g-end', step: 'graphie', title: 'g final', versions: [{ label: 'ung, ing → un, in en fin de mot', rules: [R('Graphie', 'ung', 'un', { pos: 'end' }), R('Graphie', 'ing', 'in', { pos: 'end' })] }] },
  {
    id: 'ngn',
    step: 'graphie',
    title: 'ngn',
    versions: [
      { label: 'ngn → gn', rules: [R('Graphie', 'ngn', 'gn')] },
      { label: 'ngn → nn', rules: [R('Graphie', 'ngn', 'nn')] },
    ],
  },
  { id: 'aign', step: 'graphie', title: 'aign', versions: [{ label: 'aign → agn', rules: [R('Graphie', 'aign', 'agn')] }] },
  { id: 'aige', step: 'graphie', title: 'Terminaison -aige', versions: [{ label: 'aige, aiges → age, ages en fin de mot', rules: [R('Graphie', 'aige', 'age', { pos: 'end' }), R('Graphie', 'aiges', 'ages', { pos: 'end' })] }] },
  { id: 'nm', step: 'graphie', title: 'n devant m, b, p', versions: [{ label: 'nm, nb, np → mm, mb, mp', rules: [R('Graphie', 'nm', 'mm'), R('Graphie', 'nb', 'mb'), R('Graphie', 'np', 'mp')] }] },
  { id: 'k', step: 'graphie', title: 'k', versions: [{ label: 'k → qu', rules: [R('Graphie', 'k', 'qu')] }] },
  { id: 'coeur', step: 'graphie', title: 'cuer, cueur', versions: [{ label: 'cuer, cueur → cœur en début de mot', rules: [R('Graphie', 'cueur', 'cœur', { pos: 'start' }), R('Graphie', 'cuer', 'cœur', { pos: 'start' })] }] },
  { id: 'ueil', step: 'graphie', title: 'ueil', versions: [{ label: 'ueil → euil', rules: [R('Graphie', 'ueil', 'euil')] }] },
  { id: 'uet', step: 'graphie', title: 'Terminaison -uet', versions: [{ label: 'uet → eut en fin de mot', rules: [R('Graphie', 'uet', 'eut', { pos: 'end' })] }] },
  { id: 'iau', step: 'graphie', title: 'iau', versions: [{ label: 'iau → eau', rules: [R('Graphie', 'iau', 'eau')] }] },
  { id: 'x-us', step: 'graphie', title: 'x final pour us', versions: [{ label: 'ax, ex → aux, eux en fin de mot', rules: [R('Graphie', 'ax', 'aux', { pos: 'end' }), R('Graphie', 'ex', 'eux', { pos: 'end' })] }] },
  { id: 'chier', step: 'graphie', title: 'ie après ch et g', versions: [{ label: 'chier, gier, chié, gié → cher, ger, ché, gé', rules: [R('Graphie', 'chier', 'cher'), R('Graphie', 'gier', 'ger'), R('Graphie', 'chié', 'ché'), R('Graphie', 'gié', 'gé')] }] },
  { id: 'ief', step: 'graphie', title: 'Terminaison -ief', versions: [{ label: 'ief, iefs → ef, efs en fin de mot', rules: [R('Graphie', 'ief', 'ef', { pos: 'end' }), R('Graphie', 'iefs', 'efs', { pos: 'end' })] }] },
  { id: 'our-eur', step: 'graphie', title: 'Terminaison -our', versions: [{ label: 'our, ours → eur, eurs en fin de mot', rules: [R('Graphie', 'our', 'eur', { pos: 'end' }), R('Graphie', 'ours', 'eurs', { pos: 'end' })] }] },
  {
    id: 'or-our',
    step: 'graphie',
    title: 'or pour our',
    versions: [
      { label: 'por → pour en début de mot', rules: [R('Graphie', 'por', 'pour', { pos: 'start' })] },
      { label: 'or → our partout', rules: [R('Graphie', 'or', 'our')] },
    ],
  },
  { id: 'ei-ai', step: 'graphie', title: 'ei pour ai', versions: [{ label: 'ei → ai', rules: [R('Graphie', 'ei', 'ai')] }] },
  { id: 'an-en-mots', step: 'graphie', title: 'an pour en, dans quelques mots', versions: [{ label: 'vang-, avantur-, panch-, cepandant, audianc- → veng-, aventur-, pench-, cependant, audienc-', rules: RS('Graphie', 'vang=veng avantur=aventur panch=pench cepand=cepend audianc=audienc', { pos: 'start' }) }] },
  { id: 'an-en', step: 'graphie', title: 'an pour en', versions: [{ label: 'an → en', rules: [R('Graphie', 'an', 'en')] }] },
  { id: 'seur', step: 'graphie', title: 'seur pour sur', versions: [{ label: 'seur → sur', rules: [R('Graphie', 'seur', 'sur')] }] },
  {
    id: 'eu-part',
    step: 'graphie',
    title: 'Participes en -eu',
    versions: [
      {
        label: 'veu, receu, creu, leu, conneu… → vu, recu, cru, lu, connu',
        rules: [...['ceu', 'çeu', 'veu', 'creu', 'leu', 'meu', 'nneu'].flatMap((x) => ['', 'e', 's', 'es', 't'].map((f) => R('Morphologie', x + f, x.slice(0, -2) + 'u' + f, { pos: 'end' }))), ...RS('Morphologie', 'seu=su seue=sue seus=sus seues=sues seut=sut', { pos: 'word' }), ...RS('Morphologie', 'eû=u eûe=ue eûs=us', { pos: 'end', before: 'c' })],
      },
    ],
  },
  // après oi et -eu : « cognoistre » est devenu « cognaître »
  { id: 'cogn', step: 'graphie', title: 'g muet de cognoître', versions: [{ label: 'cogn, congn → conn ; cogneu → connu', rules: RS('Graphie', 'congneu=connu cogneu=connu congn=conn cogn=conn') }] },
  { id: 'eu-u', step: 'graphie', title: 'eu final pour u', ask: true, versions: [{ label: 'eu, eue, eus, eues, eut → u, ue, us, ues, ut en fin de mot', rules: ['eu', 'eue', 'eus', 'eues', 'eut'].map((x) => R('Morphologie', x, x.slice(1), { pos: 'end' })) }] },
  // avant les pluriels : « prens » n'est pas « prents »
  { id: 'ens-ends', step: 'graphie', title: 'd muet de prends, attends', versions: [{ label: 'prens, attens, entens… → prends, attends, entends', rules: ['prens', 'attens', 'entens', 'pretens', 'prétens', 'apprens', 'comprens', 'reprens', 'entreprens', 'repons', 'répons', 'descens', 'defens', 'deffens', 'défens', 'rens'].map((x) => R('Morphologie', x, x.slice(0, -1) + 'ds', { pos: 'word' })) }] },
  { id: 'nts', step: 'graphie', title: 'Pluriels en -ans, -ens', versions: [{ label: 'ans, ens → ants, ents en fin de mot', rules: [R('Morphologie', 'ans', 'ants', { pos: 'end' }), R('Morphologie', 'ens', 'ents', { pos: 'end' })] }] },
  { id: 'z-mid', step: 'graphie', title: 'z entre deux voyelles', versions: [{ label: 'z → s entre voyelles', rules: [R('Graphie', 'z', 's', { before: 'v', after: 'v' })] }] },
  { id: 'oix', step: 'graphie', title: 'Terminaison -oix', wide: true, versions: [{ label: 'oix → ois en fin de mot', rules: [R('Graphie', 'oix', 'ois', { pos: 'end' })] }] },
  { id: 'ence', step: 'graphie', title: 'c pour s', versions: [{ label: 'offenc-, -fence, -pence, -ponce → offens-, -fense, -pense, -ponse', rules: [R('Graphie', 'offenc', 'offens', { pos: 'start' }), ...RS('Graphie', 'fence=fense fences=fenses pence=pense pences=penses ponce=ponse ponces=ponses', { pos: 'end' })] }] },
  { id: 'savant', step: 'graphie', title: 'Graphies savantes', versions: [{ label: 'chol, thr → col, tr ; stil-, mist-, tiran-, cilind- → styl-, myst-, tyran-, cylind-', rules: [...RS('Graphie', 'chol=col thr=tr'), ...RS('Graphie', 'stil=styl mist=myst tiran=tyran cilind=cylind', { pos: 'start' })] }] },
  {
    id: 'z-end',
    step: 'graphie',
    title: 'z final',
    versions: [
      { label: 'z → s en fin de mot', rules: [R('Graphie', 'z', 's', { pos: 'end' })] },
      { label: 'tez → tés en fin de mot', rules: [R('Graphie', 'tez', 'tés', { pos: 'end' })] },
    ],
  },
  { id: 'petits-mots', step: 'graphie', title: 'Petits mots', versions: [{ label: 'avecque, neantmoins, tems… → avec, néanmoins, temps', rules: [{ kind: 'list', cat: 'Graphie', name: 'Petits mots', list: SMALL_WORDS }] }] },
  { id: 'doubles', step: 'graphie', title: 'Consonnes doubles ou simples', build: doubleList, versions: [{ label: 'd’après le lexique, mot par mot', rules: [] }] },
  { id: 'accents', step: 'accents', title: 'Accents d’après le lexique', versions: [{ label: 'Accents du lexique, au choix mot par mot', rules: [{ kind: 'lex', cat: 'Accents', choice: 'each' }] }] },
];

/** Un des motifs figure-t-il dans le mot ? En une passe, même quand l'entrée en compte trente. */
function anyOf(froms: readonly string[]): (x: string) => boolean {
  if (froms.length === 1) return (x) => x.includes(froms[0]);
  const re = new RegExp(froms.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'u');
  return (x) => re.test(x);
}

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
  /** Règles mesurées : celles de la version, ou celles tirées du texte (`build`). */
  rules: Spec[];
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
  /** Forme de chaque forme d'origine avant elles : les règles déjà écrites sont passées. */
  startForms: string[];
  /** Formes d'origine qu'une liste déjà écrite fixe : aucune proposition n'y touche. */
  locked: ReadonlySet<number>;
  /** Entrées déjà couvertes par une règle existante. */
  present: Set<string>;
  /** Pour chaque entrée retenue : formes que son changement laisse inconnues au bout des propositions, à ne pas toucher. */
  spoiled: Map<string, FormEx[]>;
}

export interface Selection {
  /** Entrée retenue → version choisie. */
  chosen: Map<string, number>;
  /** Entrée → formes à mettre en exception (formes « from » en minuscules). */
  exc: Map<string, Set<string>>;
}

const lower = (x: string) => x.normalize('NFC').toLowerCase();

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
  locked: Set<number>;
  /** Formes jamais écrites en minuscules dans le texte : sans doute des noms propres. */
  names: Set<number>;
  /** Formes le plus souvent suivies d'une apostrophe. */
  elided: Set<number>;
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

/** Formes le plus souvent suivies d'une apostrophe : « i' », « auiourd' ». */
function elidedForms(doc: Doc, done: ReadonlySet<number> | undefined): Set<number> {
  const n = new Map<number, number>();
  const watched = new Set(doc.forms.flatMap((x, f) => (/^(?:i|au[ij]ourd)$/i.test(x) ? [f] : [])));
  if (watched.size)
    for (let w = 0; w < doc.wordForm.length; w++) {
      const f = doc.wordForm[w];
      if (!watched.has(f) || done?.has(w)) continue;
      const next = doc.blocks[doc.wordBlock[w]].text[doc.tokStart[doc.wordToken[w] + 1]];
      n.set(f, (n.get(f) ?? 0) + (next === "'" || next === '’' ? 1 : -1));
    }
  return new Set([...n].filter(([, x]) => x > 0).map(([f]) => f));
}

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
  // « & » et « ⁊ » se traitent comme des mots, sans être des lettres
  for (let f = 0; f < nForms; f++) if (count[f] && /[\p{L}&⁊]/u.test(doc.forms[f])) ids.push(f);

  const memo = new Map<string, boolean>();
  const known = (x: string) => {
    const seen = memo.get(x);
    if (seen !== undefined) return seen;
    // accents composés ou décomposés (e + accent combinant) : même mot
    const k = x.normalize('NFC').toLowerCase();
    let v = memo.get(k);
    if (v === undefined) {
      v = isKnownWord(lex, k);
      memo.set(k, v);
    }
    if (k !== x) memo.set(x, v);
    return v;
  };

  /** La forme existe telle quelle, accents compris : un mot déjà moderne ; ou deux mots collés, à couper (« nest »). */
  const memoExact = new Map<string, boolean>();
  const exact = (x: string) => {
    let v = memoExact.get(x);
    if (v === undefined) {
      const k = x.normalize('NFC').toLowerCase();
      v = !OLD.test(k) && (lex.has(k) || hidesElision(doc, k));
      memoExact.set(x, v);
    }
    return v;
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
  const locked = new Set<number>();
  const cur0 = ids.map((f) => {
    let s = doc.forms[f];
    for (const c of pre) {
      const fixed = c.final && c.matches?.(s, doc.forms[f]);
      s = c.fn(s, doc.forms[f], 0);
      if (fixed) {
        locked.add(f);
        break;
      }
    }
    return s;
  });
  let unknown = 0;
  for (const s of cur0) if (!known(s)) unknown++;
  const lowerForms = new Set(ids.map((f) => doc.forms[f]).filter((x) => x === x.toLowerCase()).map(lower));
  const names = new Set(ids.filter((f) => /^\p{Lu}[^\p{Lu}]+$/u.test(doc.forms[f]) && !lowerForms.has(lower(doc.forms[f]))));
  return { names, elided: elidedForms(doc, done), doc, lex, preKey, done, ids, count, firstW, chars: [...chars.values()].sort((a, b) => b.n - a.n), cur0, locked, unknown, known, exact };
}

/**
 * Analyse le texte.
 * @param existing règles déjà écrites (appliquées d'abord, sauf la règle d'accents)
 * @param cache mémoire d'un appel à l'autre (facultative)
 * @param done mots corrigés à la main : laissés de côté (facultatif)
 * @param decide appelée pour chaque entrée dès qu'elle est mesurée : peut compléter `sel` pour elle (facultatif)
 */
export function analyse(
  doc: Doc,
  lex: Lexicon,
  existing: readonly RuleDef[],
  sel: Selection,
  catalog: CatalogEntry[] = CATALOG,
  cache: AnalysisCache = newCache(),
  done?: ReadonlySet<number>,
  decide?: (entry: CatalogEntry, evs: Eval[]) => void,
): Analysis {
  const preKey = JSON.stringify(existing.filter((r) => !r.off));
  if (!cache.base || cache.base.doc !== doc || cache.base.lex !== lex || cache.base.preKey !== preKey || cache.base.done !== done) {
    cache.base = makeBase(doc, lex, existing, preKey, catalog, done);
    cache.keys = [];
    cache.curs = [];
    cache.evs = [];
  }
  const { ids, count, firstW, locked, known, exact, names, elided } = cache.base;
  let cur = cache.base.cur0;
  // formes en minuscules, pour écarter vite celles qu'une version ne peut pas toucher
  let low: string[] | null = null;

  const present = new Set<string>();
  const written = existing.filter((r) => !r.off && r.kind === 'sub').flatMap(subParts);
  const evals = new Map<string, Eval[]>();
  const step = (rules: CompiledRule[], s: string, orig: string): string => {
    for (const c of rules) {
      const fs = formsOf(c, s, orig);
      s = fs.find((x) => x !== s && known(x)) ?? fs[0];
    }
    return s;
  };

  const taken: Taken[] = [];
  let key = '';
  catalog.forEach((entry, idx) => {
    let ev: Eval[];
    if (cache.keys[idx] === key && cache.curs[idx] === cur) ev = cache.evs[idx];
    else {
      ev = entry.versions.map((v) => {
        const specs = entry.build ? entry.build(ids.map((f, i) => ({ form: cur[i], known: locked.has(f) || known(cur[i]), name: names.has(f) })), lex) : v.rules;
        const comp = specs.map((sp, k) => compileRule({ ...sp, id: entry.id + k }, lex));
        const one = comp.map((c) => [c]);
        const froms = specs.every((sp) => sp.kind === 'sub') ? specs.map((sp) => lower(sp.from!)) : null;
        const hit = froms && anyOf(froms);
        if (froms) low ??= cur.map(lower);
        const e: Eval = { rules: specs, touched: 0, touchedN: 0, gains: [], gainN: 0, losses: [], lossN: 0, others: 0, othersEx: [], perRule: comp.map(() => 0), exists: [] };
        for (let i = 0; i < ids.length; i++) {
          if (hit && !hit(low![i])) continue;
          const s = cur[i];
          const f = ids[i];
          if (locked.has(f) || (entry.elided && !elided.has(f))) continue;
          let out = s;
          if (entry.step === 'accents') {
            const nfc = s.normalize('NFC');
            if (lex.has(nfc)) continue;
            out = lex.variants(nfc)[0] ?? s;
            if (out !== s) e.perRule[0]++;
          } else {
            let lo = low ? low[i] : '';
            for (let k = 0; k < comp.length; k++) {
              // la règle ne trouve pas son motif : rien à calculer
              if (froms && !lo.includes(froms[k])) continue;
              const next = step(one[k], out, doc.forms[f]);
              if (next === out) continue;
              e.perRule[k]++;
              out = next;
              if (froms) lo = lower(out);
            }
          }
          if (out === s) continue;
          e.touched++;
          e.touchedN += count[f];
          const x = { orig: doc.forms[f], from: s, to: out, n: count[f], w: firstW[f] };
          // une perte : un mot déjà moderne, tel quel, que la règle changerait (« esté », à moderniser, n'en est pas une),
          // ou un mot moderne à ses accents près que la règle rendrait méconnaissable (predictions → preditions)
          if (entry.elided) {
            e.gains.push(x);
            e.gainN += count[f];
          } else if (entry.step === 'accents' ? FALSE_FRIENDS.has(lower(s)) : exact(s) || (known(s) && !known(out))) {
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
    const has = (sp: Spec) => (sp.kind === 'lex' ? existing.some((r) => !r.off && r.kind === 'lex') : written.some((p) => samePart(p, sp)));
    for (let k = 0; k < ev.length; k++) ev[k].exists = ev[k].rules.map(has);
    const isPresent =
      entry.step === 'accents'
        ? existing.some((r) => !r.off && r.kind === 'lex')
        : ev.some((e) => e.exists.some(Boolean) && e.exists.every((x, j) => x || e.perRule[j] === 0));
    if (isPresent) present.add(entry.id);
    evals.set(entry.id, ev);
    if (!isPresent) decide?.(entry, ev);

    // si l'entrée est retenue, le texte avance : les suivantes sont mesurées après elle
    const vi = isPresent ? undefined : sel.chosen.get(entry.id);
    const exc = sel.exc.get(entry.id) ?? new Set<string>();
    key += '|' + entry.id + ':' + (vi ?? '-') + ':' + [...exc].sort().join(',');
    if (vi !== undefined && entry.step !== 'accents') {
      const comp = ev[vi].rules.map((sp, k) => compileRule({ ...sp, id: entry.id + k }, lex));
      const could = anyOf(ev[vi].rules.map((sp) => (sp.kind === 'sub' ? lower(sp.from!) : '')));
      const t: Taken = { entry, exc, before: cur, after: cur, run: (s, orig) => (could(lower(s)) ? step(comp, s, orig) : s) };
      taken.push(t);
      // état suivant : réutilisé tel quel si la réponse n'a pas changé
      const nextKey = key;
      if (cache.keys[idx + 1] === nextKey && cache.curs[idx + 1]) {
        cur = cache.curs[idx + 1];
        low = null;
      } else {
        const froms = ev[vi].rules.map((sp) => (sp.kind === 'sub' ? lower(sp.from!) : ''));
        const hit = anyOf(froms);
        const lw = (low ??= cur.map(lower));
        const next = cur.slice();
        const nextLow = lw.slice();
        for (let i = 0; i < next.length; i++) {
          if (locked.has(ids[i]) || (entry.elided && !elided.has(ids[i])) || exc.has(cur[i].toLowerCase()) || !hit(lw[i])) continue;
          next[i] = step(comp, cur[i], doc.forms[ids[i]]);
          if (next[i] !== cur[i]) nextLow[i] = lower(next[i]);
        }
        cur = next;
        low = nextLow;
      }
      t.after = cur;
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
  const startForms = doc.forms.slice();
  const { cur0 } = cache.base;
  ids.forEach((f, i) => {
    finalForms[f] = cur[i];
    startForms[f] = cur0[i];
  });

  const spoiled = findSpoiled(cache.base, taken);

  return { finalForms, startForms, locked, spoiled, forms: ids.length, words: doc.wordForm.length, manual: done?.size ?? 0, unknown: cache.base.unknown, chars: cache.base.chars, evals, remaining, present };
}

/** Proposition retenue : état du texte avant elle, et ce qu'elle fait d'une forme. */
interface Taken {
  entry: CatalogEntry;
  exc: ReadonlySet<string>;
  before: string[];
  after: string[];
  run: (s: string, orig: string) => string;
}

/**
 * Formes qu'une proposition change à tort, vu au bout de toutes les propositions retenues :
 * - sans ce changement, le mot serait reconnu (« estoient » : « etoient » puis « étaient », et non « etojent ») ;
 * - un nom propre probable (jamais en minuscules dans le texte) qu'une graphie change sans mener à un mot connu (Descartes).
 */
function findSpoiled(base: Base, taken: readonly Taken[]): Map<string, FormEx[]> {
  const { doc, ids, count, firstW, locked, known, names } = base;
  const out = new Map<string, FormEx[]>();
  const tail = (s: string, orig: string, from: number) => {
    for (let j = from; j < taken.length; j++) if (!taken[j].exc.has(s.toLowerCase())) s = taken[j].run(s, orig);
    return s;
  };
  const last = taken.at(-1)?.after ?? [];
  taken.forEach((t, j) => {
    // les caractères anciens n'ont pas d'exception : ils sont toujours à remplacer
    if (t.entry.step === 'car' || t.entry.elided) return;
    const xs: FormEx[] = [];
    ids.forEach((f, i) => {
      const orig = doc.forms[f];
      const from = t.before[i];
      if (locked.has(f)) return;
      // inchangée, sans être une exception : rien à juger
      if (t.after[i] === from && !t.exc.has(from.toLowerCase())) return;
      // changée, et reconnue au bout
      if (t.after[i] !== from && known(last[i])) return;
      const to = t.run(from, orig);
      if (to === from || known(tail(to, orig, j + 1))) return;
      if (known(tail(from, orig, j + 1)) || (t.entry.step === 'graphie' && names.has(f))) xs.push({ orig, from, to, n: count[f], w: firstW[f] });
    });
    if (xs.length) out.set(t.entry.id, xs.sort((a, b) => b.n - a.n));
  });
  return out;
}

/** Formes que la proposition abîmerait, sur le coup ou au bout des autres : ses exceptions. */
export function toKeep(an: Analysis, id: string, vi: number): FormEx[] {
  const losses = an.evals.get(id)?.[vi]?.losses ?? [];
  const seen = new Set(losses.map((x) => x.from));
  return [...losses, ...(an.spoiled.get(id) ?? []).filter((x) => !seen.has(x.from))].sort((a, b) => b.n - a.n);
}

/**
 * Une proposition mérite-t-elle d'être retenue d'office ? Les formes abîmées
 * sont des mots déjà modernes : elles deviennent des exceptions. On retient
 * donc ce qui gagne des formes, tant que les exceptions ne sont pas plus de
 * deux fois plus nombreuses que les formes gagnées (huit fois si l'entrée est `wide`).
 */
export function worthIt(e: Eval, wide = false): boolean {
  return e.gains.length > 0 && e.losses.length <= (wide ? 8 : 2) * e.gains.length;
}

/** Une proposition vaut-elle d'être montrée ? Pas si elle abîme bien plus de formes qu'elle n'en gagne. */
export function worthShowing(e: Eval): boolean {
  return e.gains.length > 0 && e.losses.length <= 8 * e.gains.length;
}

/** Version conseillée : le meilleur bilan (gains moins pertes, en occurrences). */
export function bestVersion(evs: Eval[]): number {
  let best = 0;
  for (let i = 1; i < evs.length; i++) if (evs[i].gainN - evs[i].lossN > evs[best].gainN - evs[best].lossN) best = i;
  return best;
}

/** Met en exception ce que les propositions retenues abîmeraient au bout ; faux si rien n'est à ajouter. */
function protect(an: Analysis, sel: Selection): boolean {
  let more = false;
  for (const [id, xs] of an.spoiled) {
    const exc = new Set(sel.exc.get(id));
    const n = exc.size;
    for (const x of xs) exc.add(x.from.toLowerCase());
    if (exc.size === n) continue;
    sel.exc.set(id, exc);
    more = true;
  }
  return more;
}

/** Réponses par défaut, en une passe : chaque entrée est mesurée après celles déjà retenues. */
export function defaultSelection(
  doc: Doc,
  lex: Lexicon,
  existing: readonly RuleDef[],
  catalog: CatalogEntry[] = CATALOG,
  cache: AnalysisCache = newCache(),
  done?: ReadonlySet<number>,
): Selection {
  const sel = { chosen: new Map<string, number>(), exc: new Map<string, Set<string>>() };
  analyse(doc, lex, existing, sel, catalog, cache, done, (entry, evs) => {
    const vi = bestVersion(evs);
    if (entry.ask || !worthIt(evs[vi], entry.wide)) return;
    sel.chosen.set(entry.id, vi);
    if (evs[vi].losses.length) sel.exc.set(entry.id, new Set(evs[vi].losses.map((x) => x.from.toLowerCase())));
  });
  // une exception change la suite : on recommence jusqu'à ce que rien ne soit plus abîmé
  for (let i = 0; i < 4; i++) if (!protect(analyse(doc, lex, existing, sel, catalog, cache, done), sel)) break;
  return sel;
}

/**
 * Règles à créer pour la sélection : une par proposition retenue, avec ses
 * exceptions, un exemple et un contre-exemple tirés du texte.
 */
export function rulesFor(an: Analysis, sel: Selection, catalog: CatalogEntry[] = CATALOG): Spec[] {
  const out: Spec[] = [];
  for (const entry of catalog) {
    const vi = sel.chosen.get(entry.id);
    if (vi === undefined || an.present.has(entry.id)) continue;
    const ev = an.evals.get(entry.id)?.[vi];
    const exc = [...(sel.exc.get(entry.id) ?? [])];
    // une seule règle par proposition ; sans les remplacements qui ne touchent aucun mot du texte, ou déjà écrits
    const specs = (ev?.rules ?? entry.versions[vi].rules).filter((_, k) => !ev || (ev.perRule[k] && !ev.exists[k]));
    if (!specs.length) continue;
    const r: Spec = { ...specs[0] };
    if (specs.length > 1) r.more = specs.slice(1).map(({ from, to, pos, before, after }) => ({ from, to, ...(pos && { pos }), ...(before && { before }), ...(after && { after }) }));
    if (specs.some((sp) => sp.choice === 'each')) r.choice = 'each';
    const c = compileRule({ ...r, id: 'x' });
    // exceptions : seulement les formes que la règle changerait
    const mine = r.kind === 'sub' ? exc.filter((f) => formsOf(c, f, f).some((x) => x !== f)) : exc;
    if (mine.length) r.exc = mine;
    if (r.kind === 'sub') {
      const ex = specs.flatMap((sp) => sp.ex ?? []);
      const g = ev?.gains.find((x) => formsOf(c, x.from, x.from).includes(x.to));
      if (g && !ex.some((e) => e.a === g.from)) ex.push({ a: g.from, b: g.to });
      if (ex.length) r.ex = ex.slice(-2);
      const l = ev?.losses.find((x) => mine.includes(x.from.toLowerCase()) && formsOf(c, x.from, x.from).some((f) => f !== x.from));
      if (l) r.cex = [l.from];
    }
    out.push(r);
  }
  return out;
}
