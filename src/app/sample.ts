/**
 * Données d'essai : un extrait du Discours de la méthode (1637, transcription
 * FreEM Norm, CC BY 4.0) et un profil d'exemple. Rien n'est chargé sans que
 * l'expert le demande.
 */

import type { RuleDef } from '../engine';
import type { SourceBlock } from '../io';
import type { ProfileFile } from '../io';
import sampleText from '../../tests/fixtures/descartes-1637.txt?raw';

export const SAMPLE_NAME = 'Descartes, Discours de la méthode (1637), extrait';

export function sampleBlocks(): SourceBlock[] {
  const paras = sampleText
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return [
    { role: 'head', level: 1, runs: [{ t: 'DISCOVRS DE LA METHODE', f: '' }] },
    { role: 'head', level: 2, runs: [{ t: 'Premiere partie', f: 'i' }] },
    ...paras.map((t): SourceBlock => ({ role: 'p', runs: [{ t, f: '' }] })),
  ];
}

const EXAMPLE_RULES: RuleDef[] = [
  { id: 'ex-s', cat: 'Lettres ramistes et s long', kind: 'sub', from: 'ſ', to: 's', ex: [{ a: 'eſt', b: 'est' }] },
  { id: 'ex-amp', cat: 'Abréviations', kind: 'sub', from: '&', to: 'et', pos: 'word', ex: [{ a: '&', b: 'et' }] },
  { id: 'ex-uv', cat: 'Lettres ramistes et s long', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v', ex: [{ a: 'auoir', b: 'avoir' }], cex: ['ceux'] },
  { id: 'ex-a', cat: 'Accents', kind: 'sub', from: 'a', to: 'à / a', choice: 'each', pos: 'word' },
  { id: 'ex-lex', cat: 'Accents', kind: 'lex', choice: 'each', exc: ['des', 'a'] },
];

/** Profil d'exemple, à charger depuis l'onglet Profils. */
export const EXAMPLE_PROFILE: ProfileFile = {
  format: 'moderniser/profil',
  version: 1,
  profil: { id: 'exemple', nom: 'Exemple (s long, &, u/v, accents)', version: '1' },
  regles: EXAMPLE_RULES.map((r) => ({ ...r, prof: 'exemple' })),
};
