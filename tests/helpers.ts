import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildDoc, Lexicon, type RuleDef } from '../src/engine';

export const fixture = (name: string) => readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8');

export const descartesDoc = () =>
  buildDoc(
    fixture('descartes-1637.txt')
      .split('\n')
      .filter(Boolean)
      .map((text) => ({ role: 'p' as const, text })),
  );

export const demoLexicon = () => new Lexicon(fixture('lexique-demo.txt').split('\n'));

/** Les règles de départ de la maquette, dans son ordre. */
export const START_RULES: RuleDef[] = [
  { id: 'r1', prof: 'socle', cat: 'Lettres ramistes et s long', kind: 'sub', from: 'ſ', to: 's', pos: 'any', before: 'any', after: 'any' },
  { id: 'r2', prof: 'socle', cat: 'Abréviations', kind: 'sub', from: '&', to: 'et', pos: 'word' },
  { id: 'r3', prof: 'socle', cat: 'Lettres ramistes et s long', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v', cex: ['ceux', 'deux'] },
  { id: 'r5', prof: 'socle', cat: 'Accents', kind: 'sub', from: 'a', to: 'à / a', choice: 'each', pos: 'word' },
  {
    id: 'r4',
    prof: 'xvii',
    name: 'Dictionnaire de formes',
    cat: 'Graphie',
    kind: 'list',
    list: 'meſme = même\neſtre = être\neſgale = égale\nconnoiſſance = connaissance / connoissance',
  },
  { id: 'r6', prof: 'socle', cat: 'Accents', kind: 'lex', choice: 'each', cex: ['des', 'a'] },
];

/** Numéro du premier mot dont la forme d'origine est `text`. */
export function findWord(doc: ReturnType<typeof buildDoc>, text: string, nth = 0): number {
  let seen = 0;
  for (let w = 0; w < doc.wordForm.length; w++) {
    if (doc.forms[doc.wordForm[w]] === text && seen++ === nth) return w;
  }
  throw new Error('Mot introuvable : ' + text);
}
