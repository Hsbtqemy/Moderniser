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

/** Forme repliée pour reconnaître un mot sans tenir compte des accents ni du s long : « Là » → « la ». */
export function fold(w: string): string {
  // sans accent (la plupart des mots) : rien à décomposer
  if (!/[^a-zA-Zſ]/.test(w)) return w.toLowerCase().replace(/ſ/g, 's');
  return w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ſ/g, 's');
}

/** Caractère hors de l'usage moderne (ſ, õ, & …) : un mot qui en garde un n'est pas un mot moderne. */
export const OLD_CHARS = /[^a-zàâäçéèêëîïôöùûüÿœæ'’-]/;

/**
 * Mots anciens que le lexique confond avec un mot moderne rare, à un accent près : « mout » (moult) n'est pas
 * « moût », ni « cele » (celle) « cèle ». Ils ne sont pas reconnus, et la règle d'accents ne doit pas y toucher.
 */
export const FALSE_FRIENDS: ReadonlySet<string> = new Set('mout cele celes bele beles tele teles sai çou fame fames nes vet ves alé alés assés'.split(' '));

/**
 * Graphies anciennes que le lexique prend pour un mot moderne, souvent rare (« ceste », gant de combat ; « il teste »),
 * et la forme moderne attendue. Une orthographe seulement : un mot vieilli (« moult », « jusques ») n'y est pas.
 */
export const OLD_SPELLINGS: ReadonlyMap<string, readonly string[]> = new Map(
  `estes êtes, este été, ceste cette, cestes cettes, teste tête, testes têtes, fenestre fenêtre, fenestres fenêtres, preste prête, prestes prêtes,
  prester prêter, haste hâte, hastes hâtes, baston bâton, bastons bâtons, fustes fûtes, encor encore, voila voilà, dés dès, prés près, o ô, pole pôle,
  boëtte boîte, crû cru, crûs crus, leu lu, liure livre/lire, liures livres, iambe jambe, iambes jambes, av au, mays mais, puys puis, gay gai, gays gais,
  amans amants, cens cents, défens défends, répons réponds, avés avez, affin afin, menasse menace, bled blé, convent couvent, i j, nôtre notre, vôtre votre`
    .split(',')
    .map((x) => x.trim().split(' '))
    .map(([old, now]) => [old, now.split('/')]),
);

/**
 * Formes rares du lexique qui cachent une graphie ancienne très courante : « avoient » (avaient) y est une forme
 * d'« avoyer ». Écartées à la construction du lexique.
 */
const HIDING: ReadonlySet<string> = new Set(['avoient']);

/** Mot élidé et son suivant, écrits d'un tenant par une règle : « l'autre ». */
const ELIDED = /^(?:[cdjlmnst]|(?:jus|lors|puis|quoi)?qu)'(?=[aeiouyhàâéèêëîïôœæ])/;

/**
 * Mot du lexique, tel quel ou à ses accents près (« devotion » : dévotion), casse et
 * composition ignorées ; après une élision, c'est le second mot qui compte (« l'autre »).
 */
export function isKnownWord(lex: Lexicon, x: string): boolean {
  const k = x.normalize('NFC').toLowerCase();
  if (OLD_CHARS.test(k)) return false;
  if (lex.has(k) || (!FALSE_FRIENDS.has(k) && lex.variants(k).length > 0)) return true;
  if (!/['’]/.test(k)) return false;
  const e = k.replace(/’/g, "'");
  return e !== k ? isKnownWord(lex, e) : ELIDED.test(e) && isKnownWord(lex, e.replace(ELIDED, ''));
}

export class Lexicon {
  private readonly set: Set<string>;
  /**
   * Formes de chaque clé, la plus fréquente d'abord. Pour gagner de la place,
   * une clé qui n'a qu'une forme, identique à la clé (le cas de la plupart des
   * mots), n'y figure pas : sa forme se retrouve dans `set`.
   */
  private readonly byKey = new Map<string, string[]>();
  /** Formes composées de deux mots (peut-être, aujourd'hui), par mots repliés : « peut etre ». */
  private readonly pairs = new Map<string, string[]>();
  /** Nombre maximal de formes partageant une même clé. */
  readonly maxVariants: number;

  /**
   * @param words formes du lexique (en minuscules). Dans une même clé, l'ordre
   *   donné est gardé : c'est l'ordre des variantes proposées.
   * @param freq fréquence de chaque forme, pour classer les variantes (facultatif)
   */
  constructor(words: Iterable<string>, freq?: ReadonlyMap<string, number>) {
    this.set = new Set<string>();
    const groups = new Map<string, string[]>();
    for (const raw of words) {
      const w = raw.trim().toLowerCase();
      if (!w || w.startsWith('#') || HIDING.has(w) || this.set.has(w)) continue;
      this.set.add(w);
      if (/[-'’]/.test(w)) {
        const p = w.split(/[-'’]/);
        if (p.length === 2 && p[0] && p[1]) {
          const pk = fold(p[0]) + ' ' + fold(p[1]);
          const l = this.pairs.get(pk);
          if (l) l.push(w);
          else this.pairs.set(pk, [w]);
        }
      }
      const k = lexKey(w);
      const list = groups.get(k);
      if (list === SELF) groups.set(k, [k, w]);
      else if (list) list.push(w);
      else groups.set(k, k === w ? SELF : [w]);
    }
    let max = 1;
    for (const [k, list] of groups) {
      if (list === SELF) continue;
      // une clé dont la seule forme est elle-même, arrivée après d'autres : on la remet dans la liste
      if (this.set.has(k) && !list.includes(k)) list.unshift(k);
      if (freq) list.sort((a, b) => (freq.get(b) ?? 0) - (freq.get(a) ?? 0));
      if (list.length > max) max = list.length;
      this.byKey.set(k, list);
    }
    this.maxVariants = max;
  }

  get size(): number {
    return this.set.size;
  }

  /** Toutes les formes, en minuscules. */
  words(): Iterable<string> {
    return this.set;
  }

  has(w: string): boolean {
    return this.set.has(w.toLowerCase());
  }

  /** Formes composées de deux mots, par mots repliés (« au dessus » → « au-dessus »). */
  get compounds(): ReadonlyMap<string, readonly string[]> {
    return this.pairs;
  }

  /** Formes modernes de même clé que `w`, sans `w` lui-même, la plus fréquente en premier. */
  variants(w: string): string[] {
    const lw = w.toLowerCase();
    const k = lexKey(lw);
    const list = this.byKey.get(k) ?? (this.set.has(k) ? [k] : null);
    return list ? list.filter((x) => x !== lw) : [];
  }
}

/** Repère : clé dont la seule forme est la clé elle-même. */
const SELF: string[] = [];

export const EMPTY_LEXICON = new Lexicon([]);
