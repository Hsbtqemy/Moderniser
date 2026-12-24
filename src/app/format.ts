// Nombres et accords, écrits partout de la même façon.
export const fmt = (n: number): string => n.toLocaleString('fr-FR');

/** « 1 mot », « 2 312 mots ». */
export const count = (n: number, one: string, many = one + 's'): string => fmt(n) + ' ' + (n > 1 ? many : one);
