/**
 * Fichiers de travail.
 *
 * - Le fichier de projet garde tout ce qu'il faut pour reprendre : le texte
 *   importé (avec sa structure), les profils et les règles, les décisions,
 *   les corrections manuelles, le journal, l'état de la relecture.
 * - Le fichier de profil transporte un jeu de règles d'un texte à l'autre.
 *   Recharger une nouvelle version d'un profil montre d'abord ce qui change ;
 *   les mots déjà traités dont la forme changerait sont gardés tels quels.
 */

import { docFingerprint, Engine, type EngineState, type Lexicon, type RuleDef } from '../engine';
import type { SourceBlock } from './format';
import { docFromSource, type TextMeta } from './import';

export interface ProfileInfo {
  id: string;
  nom: string;
  version?: string;
}

export interface ProjectFile {
  format: 'moderniser/projet';
  version: 1;
  texte: { meta: TextMeta; blocs: SourceBlock[] };
  profils: ProfileInfo[];
  regles: RuleDef[];
  etat: EngineState;
  /** État de la relecture, propre à l'interface (blocs relus…). */
  relecture?: unknown;
}

export interface ProfileFile {
  format: 'moderniser/profil';
  version: 1;
  profil: ProfileInfo;
  regles: RuleDef[];
}

// ---------------------------------------------------------------- projet

export function saveProject(
  engine: Engine,
  texte: { meta: TextMeta; blocs: SourceBlock[] },
  profils: ProfileInfo[],
  relecture?: unknown,
): ProjectFile {
  const p: ProjectFile = {
    format: 'moderniser/projet',
    version: 1,
    texte,
    profils,
    regles: engine.ruleDefs.map((d) => structuredClone(d)),
    etat: engine.exportState(docFingerprint(engine.doc)),
  };
  if (relecture !== undefined) p.relecture = relecture;
  return p;
}

export interface LoadedProject {
  engine: Engine;
  meta: TextMeta;
  blocs: SourceBlock[];
  profils: ProfileInfo[];
  relecture?: unknown;
}

export function loadProject(data: unknown, lexicon?: Lexicon): LoadedProject {
  const p = data as ProjectFile;
  if (!p || p.format !== 'moderniser/projet') throw new Error('Ce fichier n’est pas un projet Moderniser.');
  if (p.version !== 1) throw new Error('Version de projet inconnue : ' + p.version);
  const doc = docFromSource(p.texte.blocs);
  const engine = new Engine(doc, p.regles, lexicon);
  // l'empreinte vérifie que le texte relu est bien celui des décisions
  engine.importState(p.etat, docFingerprint(doc));
  return { engine, meta: p.texte.meta, blocs: p.texte.blocs, profils: p.profils ?? [], relecture: p.relecture };
}

// ---------------------------------------------------------------- profil

export function saveProfile(engine: Engine, profil: ProfileInfo): ProfileFile {
  return {
    format: 'moderniser/profil',
    version: 1,
    profil,
    regles: engine.ruleDefs
      .filter((d) => d.prof === profil.id)
      .map((d) => {
        const c = structuredClone(d);
        delete c.off; // la désactivation vaut pour un texte, pas pour le profil
        return c;
      }),
  };
}

export function readProfile(data: unknown): ProfileFile {
  const p = data as ProfileFile;
  if (!p || p.format !== 'moderniser/profil') throw new Error('Ce fichier n’est pas un profil de règles.');
  if (p.version !== 1) throw new Error('Version de profil inconnue : ' + p.version);
  if (!p.profil?.id) throw new Error('Profil sans identifiant.');
  return { ...p, regles: p.regles.map((r) => ({ ...r, prof: p.profil.id })) };
}

/** Champs qui changent ce que fait la règle ; les autres ne changent que sa description. */
export const EFFECT_FIELDS: ReadonlyArray<keyof RuleDef> = ['kind', 'from', 'to', 'pos', 'before', 'after', 'more', 'list', 'left', 'right', 'link', 'exc', 'choice', 'final', 'cs'];
const DESC_FIELDS: ReadonlyArray<keyof RuleDef> = ['name', 'cat', 'ex', 'cex', 'grid'];

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export type ChangeKind = 'ajoutee' | 'modifiee-effet' | 'modifiee-description' | 'retiree';

export interface ProfileChange {
  kind: ChangeKind;
  id: string;
  label: string;
  /** Champs modifiés. */
  fields?: string[];
}

export interface ProfileUpdatePlan {
  profil: ProfileInfo;
  changes: ProfileChange[];
  identical: number;
  /** Nouvelle liste complète des règles du texte. */
  rules: RuleDef[];
  /** Mots déjà traités dont la forme changerait : ils seront gardés tels quels. */
  frozen: Array<{ w: number; kept: string; would: string }>;
}

/**
 * Remplace les règles d'un profil par celles de sa nouvelle version, à leur
 * place dans l'ordre du texte. Une règle ajoutée se place après celle qui la
 * précède dans le profil. La désactivation propre au texte est gardée.
 */
export function mergedRules(current: readonly RuleDef[], incoming: ProfileFile): RuleDef[] {
  const pid = incoming.profil.id;
  const old = new Map(current.filter((r) => r.prof === pid).map((r) => [r.id, r]));
  const others = new Set(current.filter((r) => r.prof !== pid).map((r) => r.id));
  for (const r of incoming.regles) if (others.has(r.id)) throw new Error('La règle ' + r.id + ' existe déjà dans un autre profil.');
  const out: RuleDef[] = [];
  const firstOld = current.findIndex((r) => r.prof === pid);
  const pos = new Map<string, number>(); // identifiant → position dans out
  for (const r of current) {
    if (r.prof !== pid) out.push(r);
    else {
      const nr = incoming.regles.find((x) => x.id === r.id);
      if (nr) out.push({ ...structuredClone(nr), ...(r.off ? { off: true } : {}) });
    }
  }
  out.forEach((r, i) => pos.set(r.id, i));
  // insertion des règles ajoutées, dans l'ordre du profil
  let anchor: string | null = null;
  for (const r of incoming.regles) {
    if (old.has(r.id)) {
      anchor = r.id;
      continue;
    }
    let at: number;
    if (anchor !== null) at = out.findIndex((x) => x.id === anchor) + 1;
    else if (firstOld >= 0) {
      // avant la première règle restante du profil, sinon à la place qu'il occupait
      const i = out.findIndex((x) => x.prof === pid);
      at = i >= 0 ? i : Math.min(firstOld, out.length);
    } else at = out.length;
    out.splice(at, 0, structuredClone(r));
    anchor = r.id;
  }
  return out;
}

export function planProfileUpdate(engine: Engine, data: unknown): ProfileUpdatePlan {
  const incoming = readProfile(data);
  const pid = incoming.profil.id;
  const oldRules = engine.ruleDefs.filter((r) => r.prof === pid);
  const oldById = new Map(oldRules.map((r) => [r.id, r]));
  const newIds = new Set(incoming.regles.map((r) => r.id));
  const label = (r: RuleDef) => engine.rule(r.id)?.label ?? r.name ?? r.id;
  const changes: ProfileChange[] = [];
  let identical = 0;
  for (const r of incoming.regles) {
    const o = oldById.get(r.id);
    if (!o) {
      changes.push({ kind: 'ajoutee', id: r.id, label: r.name ?? r.id });
      continue;
    }
    const eff = EFFECT_FIELDS.filter((f) => !same(o[f], r[f]));
    const desc = DESC_FIELDS.filter((f) => !same(o[f], r[f]));
    if (eff.length) changes.push({ kind: 'modifiee-effet', id: r.id, label: label(o), fields: [...eff, ...desc] });
    else if (desc.length) changes.push({ kind: 'modifiee-description', id: r.id, label: label(o), fields: desc });
    else identical++;
  }
  for (const o of oldRules) if (!newIds.has(o.id)) changes.push({ kind: 'retiree', id: o.id, label: label(o) });

  const rules = mergedRules(engine.ruleDefs, incoming);

  // formes que donnerait la nouvelle liste, avec les mêmes décisions
  const fp = docFingerprint(engine.doc);
  const trial = new Engine(engine.doc, rules, engine.lexicon);
  trial.importState(engine.exportState(fp), fp);
  const frozen: ProfileUpdatePlan['frozen'] = [];
  for (let w = 0; w < engine.wordCount; w++) {
    if (engine.manual(w) || engine.decisionsOf(w).size === 0) continue;
    const kept = engine.form(w);
    const would = trial.form(w);
    if (kept !== would) frozen.push({ w, kept, would });
  }
  return { profil: incoming.profil, changes, identical, rules, frozen };
}

/** Applique une mise à jour de profil. Les mots touchés gardent leur forme (correction « conservée »). */
export function applyProfileUpdate(engine: Engine, plan: ProfileUpdatePlan): void {
  engine.setRules(plan.rules);
  for (const f of plan.frozen) engine.setManual(f.w, f.kept, 'kept');
}
