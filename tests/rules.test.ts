import { describe, expect, it } from 'vitest';
import { Lexicon, compileRule, formsOf, keepCase, parseList, autoLabel, type RuleDef } from '../src/engine';

const run = (def: Parameters<typeof compileRule>[0], w: string, vi = 0, lex?: Lexicon) => compileRule(def, lex).fn(w, w, vi);

describe('casse', () => {
  it('reporte la casse du mot', () => {
    expect(keepCase('EST', 'est')).toBe('EST');
    expect(keepCase('Eſt', 'est')).toBe('Est');
    expect(keepCase('eſt', 'est')).toBe('est');
  });
  it('indifférente par défaut, respectée sur demande', () => {
    expect(run({ id: 'a', kind: 'sub', from: 'v', to: 'u' }, 'Vne')).toBe('Une');
    expect(run({ id: 'a', kind: 'sub', from: 'v', to: 'u', cs: 'exact' }, 'Vne')).toBe('Vne');
    expect(run({ id: 'a', kind: 'sub', from: 'V', to: 'U', cs: 'exact' }, 'DISCOVRS')).toBe('DISCOURS');
    expect(run({ id: 'a', kind: 'sub', from: 'V', to: 'U', cs: 'exact' }, 'vne')).toBe('vne');
  });
});

describe('substitution', () => {
  it('positions', () => {
    expect(run({ id: 'a', kind: 'sub', from: 'oy', to: 'oi', pos: 'end' }, 'moy')).toBe('moi');
    expect(run({ id: 'a', kind: 'sub', from: 'oy', to: 'oi', pos: 'end' }, 'royal')).toBe('royal');
    expect(run({ id: 'a', kind: 'sub', from: 'i', to: 'j', pos: 'start' }, 'ie')).toBe('je');
    expect(run({ id: 'a', kind: 'sub', from: '&', to: 'et', pos: 'word' }, '&')).toBe('et');
  });
  it('contextes : u → v entre voyelles', () => {
    const r = { id: 'a', kind: 'sub' as const, from: 'u', to: 'v', before: 'v' as const, after: 'v' as const };
    expect(run(r, 'auoir')).toBe('avoir');
    expect(run(r, 'diuers')).toBe('divers');
    expect(run(r, 'ceux')).toBe('ceux');
  });
  it('exceptions', () => {
    const r = compileRule({ id: 'a', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v', exc: ['ceux'] });
    expect(r.fn('ceux', 'ceux', 0)).toBe('ceux');
  });
  it('variantes', () => {
    const r = compileRule({ id: 'a', kind: 'sub', from: 'a', to: 'à / a', pos: 'word', choice: 'each' });
    expect(r.maxVars).toBe(2);
    expect(r.each).toBe(true);
    expect(formsOf(r, 'a', 'a')).toEqual(['à', 'a']);
    expect(r.fn('A', 'A', 0)).toBe('À');
  });
  it('libellé automatique', () => {
    expect(autoLabel({ id: 'a', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v' })).toBe('u → v entre voyelles');
    expect(autoLabel({ id: 'a', kind: 'sub', from: 'V', to: 'U', cs: 'exact' })).toBe('V → U · casse exacte');
  });
});

describe('liste de formes', () => {
  const list = 'meſme = même\nconnoiſſance = connaissance / connoissance\nIesus = Jésus';
  it('lecture', () => {
    expect(parseList(list, false).get('connoiſſance')).toEqual(['connaissance', 'connoissance']);
  });
  it('casse indifférente ou exacte', () => {
    expect(run({ id: 'l', kind: 'list', list }, 'Meſme')).toBe('Même');
    expect(run({ id: 'l', kind: 'list', list, cs: 'exact' }, 'Meſme')).toBe('Meſme');
    expect(run({ id: 'l', kind: 'list', list, cs: 'exact' }, 'Iesus')).toBe('Jésus');
  });
  it('variantes et forme d’origine', () => {
    const r = compileRule({ id: 'l', kind: 'list', list, choice: 'each' });
    expect(r.each).toBe(true);
    expect(r.fn('connoissance', 'connoiſſance', 1)).toBe('connoissance');
    expect(r.matches!('mesme', 'meſme')).toBe(true);
    expect(r.final).toBe(true);
  });
});

describe('accents par lexique', () => {
  const lex = new Lexicon(['première', 'a', 'à', 'cote', 'côte', 'côté', 'coté', 'méthode'], new Map([['côté', 50], ['côte', 20], ['cote', 5], ['coté', 1]]));
  const r = { id: 'x', kind: 'lex' as const };
  it('pose les accents d’un mot absent du lexique', () => {
    expect(run(r, 'premiere', 0, lex)).toBe('première');
    expect(run(r, 'Methode', 0, lex)).toBe('Méthode');
  });
  it('ne touche jamais un mot qui existe', () => {
    expect(run(r, 'a', 0, lex)).toBe('a');
    expect(run(r, 'cote', 0, lex)).toBe('cote');
  });
  it('variantes classées par fréquence', () => {
    const c = compileRule({ ...r, choice: 'each' }, lex);
    expect(formsOf(c, 'cotè', 'cotè')).toEqual(['côté', 'côte', 'cote', 'coté']);
  });
  it('œ et oe sont équivalents', () => {
    expect(new Lexicon(['cœur']).variants('coeur')).toEqual(['cœur']);
  });
});

describe('s long et casse indifférente', () => {
  it('« s » ne trouve pas « ſ » (et inversement)', () => {
    expect(run({ id: 'a', kind: 'sub', from: 'est', to: 'êt', pos: 'start' }, 'eſtre')).toBe('eſtre');
    expect(run({ id: 'a', kind: 'sub', from: 'est', to: 'êt', pos: 'start' }, 'Estre')).toBe('Être');
    expect(run({ id: 'a', kind: 'sub', from: 'ſ', to: 's' }, 'SANS')).toBe('SANS');
    expect(run({ id: 'a', kind: 'sub', from: 'ſ', to: 's' }, 'eſt')).toBe('est');
  });
  it('contexte voyelle en majuscules', () => {
    expect(run({ id: 'a', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v' }, 'AUOIR')).toBe('AVOIR');
  });
});

describe('règle à plusieurs remplacements', () => {
  const c = (r: Partial<RuleDef>) => compileRule({ id: 'x', kind: 'sub', ...r });

  it('appliqués dans l’ordre, chacun avec son contexte ; exceptions communes', () => {
    const r = c({ from: 'aige', to: 'age', pos: 'end', more: [{ from: 'aiges', to: 'ages', pos: 'end' }, { from: 'sç', to: 's' }], exc: ['neige', 'plaige'] });
    expect(['couraige', 'Saiges', 'sçavoir', 'plaige', 'aigette'].map((w) => r.fn(w, w, 0))).toEqual(['courage', 'Sages', 'savoir', 'plaige', 'aigette']);
    expect(r.maxVars).toBe(1);
  });

  it('variantes : chaque remplacement qui touche le mot a les siennes', () => {
    const r = c({ from: 'ã', to: 'an / am', choice: 'each', more: [{ from: 'ẽ', to: 'en / em' }, { from: 'õ', to: 'on / om' }] });
    expect(r.each).toBe(true);
    expect(formsOf(r, 'dãs', 'dãs')).toEqual(['dans', 'dams']);
    expect(formsOf(r, 'tõ', 'tõ')).toEqual(['ton', 'tom']);
    expect(formsOf(r, 'cõtẽt', 'cõtẽt').sort()).toEqual(['comtemt', 'comtent', 'contemt', 'content']);
    expect(formsOf(r, 'mot', 'mot')).toEqual(['mot']);
  });

  it('libellé : remplacements de même contexte réunis', () => {
    expect(autoLabel({ id: 'x', kind: 'sub', from: 'aige', to: 'age', pos: 'end', more: [{ from: 'aiges', to: 'ages', pos: 'end' }] })).toBe('aige, aiges → age, ages en fin de mot');
    expect(autoLabel({ id: 'x', kind: 'sub', from: 'bt', to: 't', more: [{ from: 'bs', to: 's', pos: 'end' }] })).toBe('bt → t ; bs → s en fin de mot');
    expect(autoLabel({ id: 'x', kind: 'sub', from: 'cueur', to: 'cœur', more: [{ from: 'cuer', to: 'cœur' }] })).toBe('cueur, cuer → cœur');
  });
});
