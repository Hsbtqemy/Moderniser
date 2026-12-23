import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { autoLabel, buildDoc, Engine, gridRule, Paradigms, type GridDef, type RuleDef } from '../src/engine';

const BON: GridDef = {
  kind: 'adj',
  cases: true,
  rows: {
    ms: { subj: 'bons buens', old: 'bon buen', mod: 'bon' },
    mp: { subj: 'bon buen', old: 'bons buens', mod: 'bons' },
    fs: { subj: 'bone', old: 'bone', mod: 'bonne' },
    fp: { subj: 'bones', old: 'bones', mod: 'bonnes' },
  },
};
const rule = (g: GridDef): RuleDef => ({ id: 'g', kind: 'list', ...gridRule(g) });

describe('grille de paradigme', () => {
  it('deux cas : la forme qui change d’abord, choix à chaque fois', () => {
    const r = gridRule(BON);
    expect(r.list!.split('\n')).toEqual(['bons = bon / bons', 'buens = bon / bons', 'bon = bons / bon', 'buen = bon / bons', 'bone = bonne', 'bones = bonnes']);
    expect(r.choice).toBe('each');
  });

  it('sans les cas : le cas sujet est gardé mais ignoré, rien d’ambigu', () => {
    const r = gridRule({ ...BON, cases: undefined });
    expect(r.list!.split('\n')).toEqual(['buen = bon', 'buens = bons', 'bone = bonne', 'bones = bonnes']);
    expect(r.choice).toBeUndefined();
    expect(r.grid!.rows.ms!.subj).toBe('bons buens');
  });

  it('féminin sans e : ambigu même sans les cas', () => {
    const r = gridRule({ kind: 'adj', rows: { ms: { old: 'grant', mod: 'grand' }, fs: { old: 'Grant', mod: 'grande' } } });
    expect(r.list).toBe('grant = grand / grande');
    expect(r.choice).toBe('each');
  });

  it('cases vides, invariables et signes de la liste', () => {
    expect(gridRule({ kind: 'nom', rows: { s: { old: 'chevalier' }, p: { mod: 'chevaliers' } } }).list).toBe('');
    expect(gridRule({ kind: 'nom', rows: { s: { old: 'puis, puys', mod: 'puits' }, p: { old: 'puis = puys', mod: 'puits' } } }).list).toBe('puis = puits\npuys = puits');
  });

  it('dans le moteur : chaque occurrence se choisit', () => {
    const e = new Engine(buildDoc([{ role: 'p', text: 'Li bons rois voit les bons murs. Li bon chevalier ont une bone dame.' }]), [rule(BON)]);
    const c = e.candidates('g');
    expect(c.items.map((x) => [x.before, x.forms.join('/'), x.each])).toEqual([
      ['bons', 'bon/bons', true],
      ['bons', 'bon/bons', true],
      ['bon', 'bons/bon', true],
      ['bone', 'bonne', false],
    ]);
    e.applyCandidates(c, { choices: new Map([[1, 0], [5, 1], [8, 0]]) });
    expect([1, 5, 8, 12].map((w) => e.form(w))).toEqual(['bon', 'bons', 'bons', 'bonne']);
    expect(e.candidates('g').items).toEqual([]);
  });

  it('libellé', () => {
    expect(autoLabel(rule(BON))).toBe('Grille « bon » (6)');
  });
});

describe('formes modernes (Lexique 3)', () => {
  const p = new Paradigms(gunzipSync(readFileSync('public/lexique/fr-paradigmes.txt.gz')).toString('utf8').split('\n').filter((l) => l && !l.startsWith('#')));

  it('adjectifs, noms et déterminants, par n’importe quelle forme', () => {
    expect(p.find('bon', 'adj')).toEqual({ kind: 'adj', forms: { ms: 'bon', mp: 'bons', fs: 'bonne', fp: 'bonnes' } });
    expect(p.find('Bonnes', 'adj')!.forms.ms).toBe('bon');
    expect(p.find('cheval', 'nom')!.forms).toEqual({ s: 'cheval', p: 'chevaux' });
    expect(p.find('livre', 'nom')!.forms).toEqual({ s: 'livre', p: 'livres' });
    expect(p.find('le', 'adj')!.forms).toEqual({ ms: 'le', mp: 'les', fs: 'la', fp: 'les' });
  });

  it('passe à l’autre grille si le mot n’y est pas, sauf demande stricte', () => {
    expect(p.find('mur', 'adj')!.kind).toBe('nom');
    expect(p.find('mur', 'adj', true)).toBeNull();
    expect(p.find('xyz', 'adj')).toBeNull();
  });
});
