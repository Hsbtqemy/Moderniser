import { describe, expect, it } from 'vitest';
import { Engine, buildDoc, compileRule, formsOf, type RuleDef } from '../src/engine';
import { exportTei, pieces } from '../src/io';

const meta = { title: 'Essai', file: 'essai' };
const CY: RuleDef = { id: 'cy', kind: 'sub', from: 'cy', to: 'ci', pos: 'word' };
const CELUY: RuleDef = { id: 'uy', kind: 'sub', from: 'uy', to: 'ui', pos: 'end' };
const DEM: RuleDef = { id: 'dem', kind: 'join', left: 'celui celle ceux celles', right: 'ci là' };

function engine(text: string, rules: RuleDef[]) {
  return new Engine(buildDoc([{ role: 'p', text }]), rules);
}

describe('jonctions', () => {
  it('genre et nombre : une règle sur les formes modernisées couvre celuy cy, celles-cy, Celle la', () => {
    const e = engine('celuy cy et celles-cy, puis Celle la. Ce la reste.', [CY, CELUY, DEM]);
    // avant les règles de graphie, seul « Celle la » est reconnu (les accents ne comptent pas)
    expect(e.candidates('dem').items.map((c) => c.after)).toEqual(['Celle-là']);
    for (const id of ['cy', 'uy']) e.applyCandidates(e.candidates(id));
    const items = e.candidates('dem').items;
    expect(items.map((c) => c.before + ' → ' + c.after)).toEqual(['celui ci → celui-ci', 'celles-ci → celles-ci', 'Celle la → Celle-là'].filter((x) => !x.startsWith('celles-ci')));
    expect(e.counts().get('dem')).toBe(2);
    e.applyCandidates(e.candidates('dem'));
    expect(e.blockText(0)).toBe('celui-ci et celles-ci, puis Celle-là. Ce la reste.');
    // la règle ne propose plus rien
    expect(e.candidates('dem').items).toHaveLength(0);
  });

  it('paires particulières : soudure, variantes au cas par cas, forme d’origine reconnue', () => {
    const e = engine('Long temps apres, quoy que tard, ce la vint.', [{ id: 'p', kind: 'join', list: 'long temps = longtemps\nquoy que = quoique / quoi que\nce la = cela', choice: 'each' }]);
    const items = e.candidates('p').items;
    expect(items.map((c) => c.forms.join(' / '))).toEqual(['Longtemps', 'quoique / quoi que', 'cela']);
    expect(items[1].each).toBe(true);
    e.applyCandidates(e.candidates('p'), { choices: new Map([[items[1].w, 1]]) });
    expect(e.blockText(0)).toBe('Longtemps apres, quoi que tard, cela vint.');
  });

  it('ne joint pas à travers une ponctuation ni d’un bloc à l’autre', () => {
    const doc = buildDoc([
      { role: 'p', text: 'celle, ci celle' },
      { role: 'p', text: 'ci' },
    ]);
    const e = new Engine(doc, [DEM]);
    expect(e.candidates('dem').items).toHaveLength(0);
  });

  it('annuler, défaire, enregistrer : la jonction est une décision comme les autres', () => {
    const e = engine('ceux la viendront', [DEM]);
    const op = e.applyCandidates(e.candidates('dem'));
    expect(e.blockText(0)).toBe('ceux-là viendront');
    const j = e.junction(1)!;
    expect(j).toMatchObject({ left: 0, right: 1, text: 'ceux-là', before: 'ceux la' });
    expect(e.shown(1)).toBe('ceux-là');
    expect(e.chain(0).at(-1)).toMatchObject({ from: 'ceux la', to: 'ceux-là' });
    e.undo(op.id);
    expect(e.blockText(0)).toBe('ceux la viendront');
    e.applyCandidates(e.candidates('dem'));
    const st = e.exportState('x');
    const un = e.unapply('dem', [0]);
    expect(e.blockText(0)).toBe('ceux la viendront');
    e.undo(un.id);
    expect(e.blockText(0)).toBe('ceux-là viendront');
    const e2 = engine('ceux la viendront', [DEM]);
    e2.importState(st, 'x');
    expect(e2.blockText(0)).toBe('ceux-là viendront');
  });

  it('exports : un seul passage, l’original garde les deux mots', () => {
    const e = engine('celle cy est belle', [CY, DEM]);
    e.applyCandidates(e.candidates('cy'));
    e.applyCandidates(e.candidates('dem'));
    const ps = [...pieces(e, 0)].filter((p) => p.kind === 'word');
    expect(ps[0]).toMatchObject({ w: 0, w2: 1, orig: 'celle cy', fin: 'celle-ci' });
    const xml = exportTei(e, meta);
    expect(xml).toContain('<choice><orig>celle cy</orig><reg type="regle" ana="#regle-dem #regle-cy">celle-ci</reg></choice> est');
    expect(exportTei(e, meta, { mode: 'reg' })).toContain('<p n="1">celle-ci est belle</p>');
  });

  it('propositions de la fiche du mot ; vérifications de la règle', () => {
    const e = engine('celle la', [DEM]);
    expect(e.propositions(0).map((p) => p.forms[0])).toEqual(['celle-là']);
    expect(e.propositions(1)).toHaveLength(0);
    expect(e.wordsWithPropositions()).toEqual([0]);
    const c = compileRule({ id: 'x', kind: 'join', left: 'long', right: 'temps', link: 'solid' });
    expect(formsOf(c, 'long temps', 'long temps')).toEqual(['longtemps']);
    expect(formsOf(c, 'tres grand', 'tres grand')).toEqual(['tres grand']);
  });
});

describe('jonctions : formes de la règle', () => {
  it('« la là » dans la même liste : la forme accentuée est retenue', () => {
    const e = engine('celle la', [{ id: 'd', kind: 'join', left: 'celle', right: 'ci là la' }]);
    expect(e.candidates('d').items[0].after).toBe('celle-là');
  });
});
