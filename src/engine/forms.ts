/**
 * Table des formes établies : équivalences « forme ancienne → forme moderne »
 * validées par l'expert, réutilisables d'un texte à l'autre.
 *
 * - La table ne change rien au texte. Pour servir, elle donne une règle de type
 *   liste, limitée aux mots du texte ouvert (`formsRule`) : aperçu, journal et
 *   annulation sont ceux des autres règles.
 * - Une forme ancienne peut avoir plusieurs formes modernes admises (« a » : à, a) :
 *   l'expert choisit alors mot par mot.
 * - Le s long et les majuscules ne distinguent pas deux formes anciennes :
 *   « Connoiſſance » et « connoissance » sont la même entrée.
 */

import type { Engine } from './engine';
import type { Lexicon } from './lexicon';
import { keepCase, type RuleDef } from './rules';
import { IS_WORD, type Doc } from './text';

export interface FormEntry {
  /** Forme ancienne, sous sa clé (voir `formKey`). */
  old: string;
  /** Formes modernes admises, la première proposée d'abord. */
  forms: string[];
  /** Titres des textes où l'équivalence a été établie. */
  src?: string[];
}

export type FormsTable = ReadonlyMap<string, FormEntry>;

export const EMPTY_FORMS: FormsTable = new Map();

/** Clé d'une forme ancienne : minuscules, s long ramené à s. */
export function formKey(w: string): string {
  return w.normalize('NFC').toLowerCase().replace(/ſ/g, 's');
}

/** Forme ancienne recevable : un seul mot, au sens du découpage du texte. */
export const isOldForm = (w: string) => IS_WORD.test(w);

/** Forme moderne nettoyée, ou null si la table ne peut pas la contenir (vide, ou « / », qui sépare les variantes). */
export function cleanForm(s: string): string | null {
  const t = s.normalize('NFC').replace(/\s+/g, ' ').trim();
  return t && !t.includes('/') ? t : null;
}

const uniq = (xs: Iterable<string>) => [...new Set(xs)];

/** Ajoute des équivalences ; une forme ancienne déjà présente reçoit les formes qui lui manquent. */
export function addForms(table: FormsTable, items: Iterable<FormEntry>): FormsTable {
  const out = new Map(table);
  for (const it of items) {
    const old = formKey(it.old.trim());
    const forms = uniq(it.forms.map(cleanForm).filter((x): x is string => x !== null));
    if (!isOldForm(old) || !forms.length) continue;
    const cur = out.get(old);
    const e: FormEntry = { old, forms: uniq([...(cur?.forms ?? []), ...forms]) };
    const src = uniq([...(cur?.src ?? []), ...(it.src ?? [])]);
    if (src.length) e.src = src;
    out.set(old, e);
  }
  return out;
}

export function sortedForms(table: FormsTable): FormEntry[] {
  return [...table.values()].sort((a, b) => a.old.localeCompare(b.old, 'fr'));
}

// ---------------------------------------------------------------- fusion

export interface FormsConflict {
  old: string;
  mine: string[];
  theirs: string[];
}
export type FormsChoice = 'mine' | 'theirs' | 'both';

export interface FormsMergePlan {
  added: FormEntry[];
  /** Équivalences que la table contient déjà. */
  same: number;
  /** Même forme ancienne, formes modernes que la table n'admet pas. */
  conflicts: FormsConflict[];
  incoming: FormsTable;
}

/** Compare une table reçue à la table en place, sans rien changer. */
export function planFormsMerge(table: FormsTable, incoming: FormsTable): FormsMergePlan {
  const plan: FormsMergePlan = { added: [], same: 0, conflicts: [], incoming };
  for (const e of sortedForms(incoming)) {
    const cur = table.get(e.old);
    if (!cur) plan.added.push(e);
    else if (e.forms.every((f) => cur.forms.includes(f))) plan.same++;
    else plan.conflicts.push({ old: e.old, mine: cur.forms, theirs: e.forms });
  }
  return plan;
}

/** Fusionne. Sans choix, un désaccord garde les formes en place. */
export function applyFormsMerge(table: FormsTable, plan: FormsMergePlan, choices: ReadonlyMap<string, FormsChoice> = new Map()): FormsTable {
  const out = new Map(addForms(table, plan.added));
  for (const c of plan.conflicts) {
    const ch = choices.get(c.old) ?? 'mine';
    const theirs = plan.incoming.get(c.old)!;
    if (ch === 'theirs') out.set(c.old, theirs);
    else if (ch === 'both') out.set(c.old, addForms(new Map([[c.old, out.get(c.old)!]]), [theirs]).get(c.old)!);
  }
  return out;
}

// ---------------------------------------------------------------- formes du texte

export interface TextVariant {
  /** Forme moderne, sans la majuscule due à la place du mot. */
  form: string;
  words: number[];
  /** Occurrences corrigées à la main. */
  manual: number;
}

export interface TextForm {
  old: string;
  /** Formes données dans le texte, la plus fréquente d'abord. */
  variants: TextVariant[];
}

/** Majuscules de mise en page : lettrine (« VOſtre »), capitale égarée (« aſſeZ »). */
const oddCase = (w: string) => w !== w.toUpperCase() && w.slice(1) !== w.slice(1).toLowerCase();

/** La forme `form` donnée au mot `orig` est-elle la forme moderne `f`, à la majuscule du mot près ? */
export function sameForm(orig: string, f: string, form: string): boolean {
  // NFC : un accent écrit en un ou deux caractères ne fait pas deux formes
  const a = keepCase(orig, f).normalize('NFC');
  const b = form.normalize('NFC');
  return a === b || (oddCase(orig) && a.toLowerCase() === b.toLowerCase());
}

/** Forme moderne sans la majuscule que le mot porte dans l'original (« Roy → Roi » : roi). Un mot inconnu du lexique la garde (nom propre). */
export function baseForm(orig: string, form: string, lex: Lexicon): string {
  form = form.normalize('NFC');
  const lower = form.toLowerCase();
  if (orig === orig.toLowerCase() || !sameForm(orig, lower, form)) return form;
  // la majuscule seule ne fait pas une équivalence (« Maieſté → Maiesté »)
  if (!lex.size || lex.has(lower) || formKey(lower) === formKey(orig)) return lower;
  return lower[0].toUpperCase() + lower.slice(1);
}

/**
 * Formes modernes données dans le texte, par forme ancienne. Seuls comptent les
 * mots traités dont aucune règle ne propose plus de changement : un mot à
 * mi-chemin n'est pas encore modernisé.
 */
export function textForms(engine: Engine, table: FormsTable, lex: Lexicon, ignoreRule?: string): TextForm[] {
  const byKey = new Map<string, TextVariant[]>();
  // minuscules d'abord : elles disent si la majuscule d'une forme lui est propre
  const treated = engine.treatedForms(ignoreRule).sort((a, b) => +(a.orig !== a.orig.toLowerCase()) - +(b.orig !== b.orig.toLowerCase()));
  for (const t of treated) {
    const old = formKey(t.orig);
    let vs = byKey.get(old);
    if (!vs) byKey.set(old, (vs = []));
    const fits = (f: string) => sameForm(t.orig, f, t.form);
    const form = vs.find((v) => fits(v.form))?.form ?? table.get(old)?.forms.find(fits) ?? baseForm(t.orig, t.form, lex);
    let v = vs.find((x) => x.form === form);
    if (!v) vs.push((v = { form, words: [], manual: 0 }));
    for (const w of t.words) v.words.push(w);
    if (t.manual) v.manual += t.words.length;
  }
  const out: TextForm[] = [];
  for (const [old, variants] of byKey) {
    for (const v of variants) v.words.sort((a, b) => a - b);
    variants.sort((a, b) => b.words.length - a.words.length || a.words[0] - b.words[0]);
    out.push({ old, variants });
  }
  return out;
}

const total = (t: TextForm) => t.variants.reduce((n, v) => n + v.words.length, 0);

export interface Incoherence extends TextForm {
  /** Formes admises par la table (vide : la forme ancienne n'y est pas). */
  table: string[];
}

/** Formes anciennes modernisées de plusieurs façons, ou autrement que dans la table. */
export function incoherences(forms: readonly TextForm[], table: FormsTable): Incoherence[] {
  const out: Incoherence[] = [];
  for (const t of forms) {
    const admitted = table.get(t.old)?.forms ?? [];
    const bad = admitted.length ? t.variants.some((v) => !admitted.includes(v.form)) : t.variants.length > 1;
    if (bad) out.push({ ...t, table: admitted });
  }
  return out.sort((a, b) => total(b) - total(a) || a.old.localeCompare(b.old, 'fr'));
}

export interface Harvest {
  old: string;
  form: string;
  n: number;
  /** Premier mot concerné, pour montrer le contexte. */
  w: number;
  manual: boolean;
  /** La forme moderne figure au lexique. */
  known: boolean;
}

/** Équivalences du texte à ajouter à la table : une seule forme moderne, différente de l'ancienne, pas encore dans la table. */
export function harvest(forms: readonly TextForm[], table: FormsTable, lex: Lexicon): Harvest[] {
  const out: Harvest[] = [];
  for (const t of forms) {
    if (t.variants.length !== 1 || table.has(t.old)) continue;
    const v = t.variants[0];
    if (v.form === t.old || cleanForm(v.form) === null) continue;
    out.push({ old: t.old, form: v.form, n: v.words.length, w: v.words[0], manual: v.manual > 0, known: lex.has(v.form) });
  }
  return out.sort((a, b) => +b.manual - +a.manual || b.n - a.n || a.old.localeCompare(b.old, 'fr'));
}

// ---------------------------------------------------------------- règle

export const FORMS_PROFILE = 'formes';
export const FORMS_RULE = 'formes-etablies';

/** Règle tirée de la table, limitée aux formes anciennes que le texte contient. */
export function formsRule(table: FormsTable, doc: Doc): RuleDef {
  const lines = new Set<string>();
  for (const f of doc.forms) {
    const e = table.get(formKey(f));
    const old = f.toLowerCase();
    if (e && !(e.forms.length === 1 && e.forms[0] === old)) lines.add(old + ' = ' + e.forms.join(' / '));
  }
  return { id: FORMS_RULE, prof: FORMS_PROFILE, kind: 'list', name: 'Formes établies', cat: 'Graphie', choice: 'each', list: [...lines].sort().join('\n') };
}
