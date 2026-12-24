/**
 * Données d'essai : deux textes du corpus FreEM Norm (CC BY 4.0) — Descartes,
 * Discours de la méthode (1637), et François de Sales, Introduction à la vie
 * devote (1641), avec leurs parties et chapitres — et un profil d'exemple.
 * Le texte est produit par scripts/exemple/build.py. Rien n'est chargé sans
 * que l'expert le demande.
 */

import type { RuleDef } from '../engine';
import type { SourceBlock } from '../io';
import type { ProfileFile } from '../io';
import sampleText from './exemple.txt?raw';

export const SAMPLE_NAME = 'Textes d’essai : Descartes (1637), François de Sales (1641)';

/** « # », « ## », « ### » : titres ; toute autre ligne : un paragraphe. */
export function sampleBlocks(): SourceBlock[] {
  return sampleText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line): SourceBlock => {
      const m = /^(#{1,3}) (.*)$/.exec(line);
      if (m) return { role: 'head', level: m[1].length, runs: [{ t: m[2], f: '' }] };
      return { role: 'p', runs: [{ t: line, f: '' }] };
    });
}

const EXAMPLE_RULES: RuleDef[] = [
  { id: 'ex-s', cat: 'Lettres ramistes et s long', kind: 'sub', from: 'ſ', to: 's', ex: [{ a: 'eſt', b: 'est' }] },
  { id: 'ex-amp', cat: 'Abréviations', kind: 'sub', from: '&', to: 'et', pos: 'word', ex: [{ a: '&', b: 'et' }] },
  { id: 'ex-uu', cat: 'Lettres ramistes et s long', kind: 'sub', from: 'uu', to: 'uv', before: 'v', after: 'v', ex: [{ a: 'trouuer', b: 'trouver' }] },
  { id: 'ex-uv', cat: 'Lettres ramistes et s long', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v', ex: [{ a: 'auoir', b: 'avoir' }], cex: ['ceux'] },
  { id: 'ex-a', cat: 'Accents', kind: 'sub', from: 'a', to: 'à / a', choice: 'each', pos: 'word' },
  { id: 'ex-lex', cat: 'Accents', kind: 'lex', choice: 'each', exc: ['des', 'a'] },
];

/** Profil d'exemple, à charger depuis l'onglet Profils. */
export const EXAMPLE_PROFILE: ProfileFile = {
  format: 'moderniser/profil',
  version: 1,
  profil: { id: 'exemple', nom: 'Exemple (s long, &, u/v, accents)', version: '2' },
  regles: EXAMPLE_RULES.map((r) => ({ ...r, prof: 'exemple' })),
};
