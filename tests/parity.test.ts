import { describe, expect, it } from 'vitest';
import { Engine } from '../src/engine';
import { START_RULES, demoLexicon, descartesDoc, fixture } from './helpers';

// La maquette a servi aux essais : le moteur doit donner exactement les mêmes résultats.
const ref = JSON.parse(fixture('maquette-reference.json')) as {
  counts: [string, string][];
  after: [string, string][];
  nApplied: number;
  text: string[];
};
const num = (s: string) => (s === '—' ? 0 : Number(s));

describe('même résultat que la maquette', () => {
  it('libellés et nombre de candidats de chaque règle', () => {
    const e = new Engine(descartesDoc(), START_RULES, demoLexicon());
    const counts = e.counts();
    expect(e.rules.map((r) => [r.label, counts.get(r.id)])).toEqual(ref.counts.map(([l, c]) => [l, num(c)]));
  });

  it('après application de chaque règle, dans l’ordre', () => {
    const doc = descartesDoc();
    const e = new Engine(doc, START_RULES, demoLexicon());
    for (const r of e.rules) e.applyCandidates(e.candidates(r.id));
    const counts = e.counts();
    expect(e.rules.map((r) => [r.label, counts.get(r.id)])).toEqual(ref.after.map(([l, c]) => [l, num(c)]));
    expect(e.stats().modified).toBe(ref.nApplied);
    expect(doc.blocks.map((_, b) => e.blockText(b))).toEqual(ref.text);
  });
});
