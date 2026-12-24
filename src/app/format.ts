// Nombres et accords, écrits partout de la même façon.
export const fmt = (n: number): string => n.toLocaleString('fr-FR');

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** « aujourd’hui à 14:32 », « hier à 09:05 », « le 3 décembre 2026 ». */
export function when(at: number, now = Date.now()): string {
  const d = new Date(at);
  const ago = Math.round((day(new Date(now)) - day(d)) / 86400000);
  if (ago === 0 || ago === 1) return (ago ? 'hier' : 'aujourd’hui') + ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  return 'le ' + d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** « 1 mot », « 2 312 mots ». */
export const count = (n: number, one: string, many = one + 's'): string => fmt(n) + ' ' + (n > 1 ? many : one);
