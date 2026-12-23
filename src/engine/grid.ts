/**
 * Grille de paradigme : aide à la saisie d'une règle de liste.
 *
 * L'expert range les formes anciennes par genre et par nombre (et, s'il le demande,
 * par cas) en face des formes modernes ; la grille en tire une liste ordinaire
 * (« bone = bonne »), seule lue par le moteur.
 */

import type { RuleDef } from './rules';

export type GridKind = 'adj' | 'nom';
export type GridKey = 'ms' | 'mp' | 'fs' | 'fp' | 's' | 'p';

export interface GridRow {
  /** Formes anciennes, séparées par des espaces ; au cas régime si la grille distingue les cas. */
  old?: string;
  /** Formes du cas sujet ; ignorées si la grille ne distingue pas les cas. */
  subj?: string;
  /** Forme moderne ; plusieurs possibles, séparées par « / ». */
  mod?: string;
}

export interface GridDef {
  kind: GridKind;
  /** Distinguer le cas sujet et le cas régime (ancien français). */
  cases?: boolean;
  rows: Partial<Record<GridKey, GridRow>>;
}

export const GRID_ROWS: Record<GridKind, ReadonlyArray<{ k: GridKey; label: string }>> = {
  adj: [
    { k: 'ms', label: 'Masc. sing.' },
    { k: 'mp', label: 'Masc. plur.' },
    { k: 'fs', label: 'Fém. sing.' },
    { k: 'fp', label: 'Fém. plur.' },
  ],
  nom: [
    { k: 's', label: 'Singulier' },
    { k: 'p', label: 'Pluriel' },
  ],
};

const split = (s: string | undefined, sep: RegExp) => (s ?? '').split(sep).map((x) => x.trim()).filter(Boolean);

/** Champs de la règle tirés d'une grille : la liste, et le choix mot par mot si une forme est ambiguë. */
export function gridRule(grid: GridDef): Pick<RuleDef, 'grid' | 'list' | 'choice'> {
  const m = new Map<string, string[]>();
  for (const { k } of GRID_ROWS[grid.kind]) {
    const row = grid.rows[k];
    const mods = split(row?.mod, /\//);
    if (!row || !mods.length) continue;
    // « = » et « / » ont un sens dans la liste : ils ne peuvent pas faire partie d'une forme
    const olds = [...(grid.cases ? split(row.subj, /[\s,;=/]+/) : []), ...split(row.old, /[\s,;=/]+/)];
    for (const o of olds) {
      const key = o.toLowerCase();
      const vals = m.get(key) ?? [];
      for (const v of mods) if (!vals.includes(v)) vals.push(v);
      m.set(key, vals);
    }
  }
  const lines: string[] = [];
  let each = false;
  for (const [key, vals] of m) {
    // la forme qui change le mot d'abord : le moteur ne propose rien si la première variante le laisse tel quel
    const same = (v: string) => v.toLowerCase() === key;
    const forms = [...vals.filter((v) => !same(v)), ...vals.filter(same)];
    if (forms.length === 1 && same(forms[0])) continue;
    if (forms.length > 1) each = true;
    lines.push(key + ' = ' + forms.join(' / '));
  }
  return { grid, list: lines.join('\n'), choice: each ? 'each' : undefined };
}

/** Mot qui désigne la grille : la première forme moderne remplie. */
export function gridWord(grid: GridDef): string {
  for (const { k } of GRID_ROWS[grid.kind]) {
    const w = split(grid.rows[k]?.mod, /\//)[0];
    if (w) return w;
  }
  return '';
}
