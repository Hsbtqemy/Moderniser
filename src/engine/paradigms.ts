/**
 * Formes modernes par genre et par nombre, pour préremplir une grille de paradigme.
 */

import type { GridKey, GridKind } from './grid';

export interface Paradigm {
  kind: GridKind;
  forms: Partial<Record<GridKey, string>>;
}

/** Déterminants : Lexique 3 ne les range pas en paradigmes. */
const DETERMINERS = ['le les la les', 'un des une des', 'mon mes ma mes', 'ton tes ta tes', 'son ses sa ses', 'notre nos notre nos', 'votre vos votre vos', 'leur leurs leur leurs', 'ce ces cette ces'];

const KEYS: Record<GridKind, GridKey[]> = { adj: ['ms', 'mp', 'fs', 'fp'], nom: ['s', 'p'] };

export class Paradigms {
  private readonly byForm: Record<GridKind, Map<string, string[]>> = { adj: new Map(), nom: new Map() };

  /** @param lines « A » ou « N », puis les formes, séparées par des tabulations (case vide si la forme manque) */
  constructor(lines: Iterable<string>) {
    const all = [...DETERMINERS.map((d) => 'A\t' + d.split(' ').join('\t')), ...lines].map((l) => l.split('\t'));
    // la première forme (celle du dictionnaire) l'emporte sur les formes fléchies d'un autre mot
    for (const first of [true, false]) {
      for (const [k, ...forms] of all) {
        const m = this.byForm[k === 'A' ? 'adj' : 'nom'];
        for (const f of first ? forms.slice(0, 1) : forms.slice(1)) if (f && !m.has(f)) m.set(f, forms);
      }
    }
  }

  /** Paradigme d'un mot (par n'importe laquelle de ses formes) ; l'autre sorte de grille à défaut, sauf si `strict`. */
  find(word: string, kind: GridKind, strict = false): Paradigm | null {
    const w = word.trim().normalize('NFC').toLowerCase();
    for (const k of strict ? [kind] : [kind, kind === 'adj' ? ('nom' as const) : ('adj' as const)]) {
      const f = this.byForm[k].get(w);
      if (f) return { kind: k, forms: Object.fromEntries(KEYS[k].map((key, i) => [key, f[i] ?? ''])) };
    }
    return null;
  }
}
