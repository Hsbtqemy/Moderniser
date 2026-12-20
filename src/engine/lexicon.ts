/**
 * Lexique du français moderne, pour la règle d'accents.
 *
 * Le lexique sert à deux choses :
 * - savoir si un mot existe tel quel (il n'est alors jamais modifié) ;
 * - retrouver les formes modernes qui ne diffèrent d'un mot que par leurs accents
 *   (« premiere » → « première » ; « a » → « a / à »).
 *
 * Les formes sont rangées par clé sans accents. Les variantes peuvent être
 * classées par fréquence (la plus probable en premier) : l'expert décide toujours.
 */

/** Minuscules, sans accents, sans ligatures (œ → oe, æ → ae). */
export function lexKey(w: string): string {
  return w
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export class Lexicon {
  private readonly set: Set<string>;
  private readonly byKey = new Map<string, string[]>();
  /** Nombre maximal de formes partageant une même clé. */
  readonly maxVariants: number;

  /**
   * @param words formes du lexique (en minuscules)
   * @param freq fréquence de chaque forme, pour classer les variantes (facultatif)
   */
  constructor(words: Iterable<string>, freq?: ReadonlyMap<string, number>) {
    this.set = new Set<string>();
    for (const raw of words) {
      const w = raw.trim().toLowerCase();
      if (!w || this.set.has(w)) continue;
      this.set.add(w);
      const k = lexKey(w);
      const list = this.byKey.get(k);
      if (list) list.push(w);
      else this.byKey.set(k, [w]);
    }
    let max = 1;
    for (const list of this.byKey.values()) {
      if (freq) list.sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0));
      if (list.length > max) max = list.length;
    }
    this.maxVariants = max;
  }

  get size(): number {
    return this.set.size;
  }

  has(w: string): boolean {
    return this.set.has(w.toLowerCase());
  }

  /** Formes modernes de même clé que `w`, sans `w` lui-même, la plus fréquente en premier. */
  variants(w: string): string[] {
    const lw = w.toLowerCase();
    const list = this.byKey.get(lexKey(lw));
    return list ? list.filter((x) => x !== lw) : [];
  }
}

export const EMPTY_LEXICON = new Lexicon([]);
