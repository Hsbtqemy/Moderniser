import { describe, expect, it } from 'vitest';
import { analyse, buildDoc, CATALOG, Engine, findJoins, joinRules, knownJoins, Lexicon, newCache, type RuleDef } from '../src/engine';

const LEX = new Lexicon(['peut-être', 'au-dessus', "aujourd'hui", 'lui-même', 'chez-moi', 'par-là', 'belle-mère', 'celle-ci', 'longtemps', 'quelquefois', 'lorsque', 'davantage', 'partir']);
const doc = (...ts: string[]) => buildDoc(ts.map((text) => ({ role: 'p' as const, text })));
const find = (t: string, rules: RuleDef[] = [], done?: Set<number>) => {
  const d = doc(t);
  return findJoins(d, LEX, d.forms, rules, done);
};
const pairs = (xs: Array<{ pair: string; n: number }>) => xs.map((x) => x.pair + ' ' + x.n);
const both = { sure: true, each: true };
const ids = (rs: ReturnType<typeof joinRules>) => rs.map((r, i) => ({ ...r, id: 'j' + i }));

describe('jonctions d’après le lexique', () => {
  it('ne propose que ce que le texte contient', () => {
    const j = find('Long temps il fut au deſſus, long temps apres.');
    expect(pairs(j.sure)).toEqual(['long temps 2', 'au dessus 1']);
    expect(j).toMatchObject({ sureN: 3, each: [], eachN: 0 });
    expect(find('Rien à joindre ici.')).toEqual({ sure: [], sureN: 0, each: [], eachN: 0 });
  });

  it('cas ambigus : les deux formes au choix', () => {
    const j = find('quelque fois il peut être là ; sa belle mere en veut d’avantage');
    expect(j.sure).toEqual([]);
    expect(Object.fromEntries(j.each.map((x) => [x.pair, x.forms]))).toEqual({
      'quelque fois': ['quelquefois', 'quelque fois'],
      'peut etre': ['peut-être', 'peut être'],
      'belle mere': ['belle-mère', 'belle mère'],
      'd avantage': ['davantage', "d'avantage"],
    });
  });

  it('laisse les suites ordinaires (chez moi, par là, par tir) et ce que le lexique ne connaît pas', () => {
    const j = find('chez moi, par là, par tir, toute fois');
    expect([...j.sure, ...j.each]).toEqual([]);
    expect(knownJoins(LEX).has('toute fois')).toBe(false);
  });

  it('laisse les formes déjà liées, une ponctuation, un autre bloc et les mots corrigés à la main', () => {
    const j = find('peut-être, aujourd’hui, aujourd\'hui, long, temps');
    expect([...j.sure, ...j.each]).toEqual([]);
    const d = doc('long', 'temps');
    expect(findJoins(d, LEX, d.forms).sure).toEqual([]);
    expect(pairs(find('long temps long temps', [], new Set([1])).sure)).toEqual(['long temps 1']);
  });

  it('un trait d’union ancien sur un mot soudé est proposé', () => {
    expect(pairs(find('long-temps').sure)).toEqual(['long temps 1']);
  });

  it('les jonctions déjà écrites ne sont pas reproposées', () => {
    const t = 'long temps au dessus peut être';
    const rules = ids(joinRules(find(t), both));
    expect(rules).toHaveLength(2);
    const again = find(t, rules);
    expect([...again.sure, ...again.each]).toEqual([]);
    // une règle désactivée ne couvre rien
    expect(find(t, [{ ...rules[0], off: true }]).sure).toHaveLength(2);
  });

  it('règles créées : aperçu, choix au cas par cas, annulation', () => {
    const t = 'Long temps il peut être là, peut être.';
    const e = new Engine(doc(t), ids(joinRules(find(t), both)), LEX);
    e.applyCandidates(e.candidates('j0'));
    const c = e.candidates('j1');
    expect(c.items.map((x) => [x.each, x.forms])).toEqual([
      [true, ['peut-être', 'peut être']],
      [true, ['peut-être', 'peut être']],
    ]);
    // rien ne s'applique sans choix
    e.applyCandidates(c);
    expect(e.blockText(0)).toBe('Longtemps il peut être là, peut être.');
    e.applyCandidates(c, { choices: new Map([[c.items[0].w, 1], [c.items[1].w, 0]]) });
    expect(e.blockText(0)).toBe('Longtemps il peut être là, peut-être.');
    expect(e.candidates('j1').items).toEqual([]);
    for (const op of [...e.journal].reverse()) e.undo(op.id);
    expect(e.blockText(0)).toBe(t);
  });

  it('au cas par cas : « peut-être » déjà lié n’est pas proposé, quel que soit le trait d’union', () => {
    const e = new Engine(doc('peut-être peut‑être aujourd’hui'), [{ id: 'j', kind: 'join', list: "peut etre = peut-être / peut être\naujourd hui = aujourd'hui", choice: 'each' }], LEX);
    expect(e.candidates('j').items).toEqual([]);
  });

  it('dans l’assistant : cherchées sur le texte que les propositions retenues laissent', () => {
    const d = doc('quelque foys, luy meme');
    const none = { chosen: new Map(), exc: new Map() };
    expect(pairs(findJoins(d, LEX, analyse(d, LEX, [], none).finalForms).each)).toEqual([]);
    const an = analyse(d, LEX, [], { chosen: new Map([['y-end', 0]]), exc: new Map() }, CATALOG, newCache());
    expect(pairs(findJoins(d, LEX, an.finalForms).sure)).toEqual(['lui meme 1']);
  });

  it('une correction à la main compte pour reconnaître le premier mot, et l’ordre du texte est gardé', () => {
    const e = new Engine(doc('lonc temps et long temps'), [{ id: 'j', kind: 'join', list: 'long temps = longtemps' }], LEX);
    expect(e.candidates('j').items.map((x) => x.w)).toEqual([3]);
    e.setManual(0, 'long');
    expect(e.candidates('j').items.map((x) => x.w)).toEqual([0, 3]);
  });
});
