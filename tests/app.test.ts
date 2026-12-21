import { describe, expect, it } from 'vitest';
import { Atelier } from '../src/app/state.svelte';
import { EXAMPLE_PROFILE, sampleBlocks, SAMPLE_NAME } from '../src/app/sample';
import { saveProfile } from '../src/io';

function fresh() {
  const a = new Atelier();
  a.newProject(sampleBlocks(), { title: SAMPLE_NAME, file: 'descartes' });
  a.adoptProfile(EXAMPLE_PROFILE, null);
  return a;
}

const word = (a: Atelier, text: string, nth = 0) => {
  const d = a.doc!;
  let seen = 0;
  for (let w = 0; w < d.wordForm.length; w++) if (d.forms[d.wordForm[w]] === text && seen++ === nth) return w;
  throw new Error(text);
};

describe('atelier', () => {
  it('profil chargé, aperçu puis application', () => {
    const a = fresh();
    expect(a.profils.map((p) => p.id)).toEqual(['exemple', 'texte']);
    const n = a.counts.get('ex-s')!;
    expect(n).toBeGreaterThan(50);
    a.openPreview('ex-s');
    expect(a.pending.size).toBe(n);
    a.togglePreviewItem(word(a, 'eſt'));
    expect(a.previewSelected()).toBe(n - 1);
    a.applyPreview();
    expect(a.stats.modified).toBe(n - 1);
    expect(a.engine!.form(word(a, 'eſt'))).toBe('eſt');
    expect(a.counts.get('ex-s')).toBe(1);
  });

  it('exemple : texte et règles d’exemple chargés ensemble, une seule fois', () => {
    const a = new Atelier();
    a.openSample();
    expect(a.profils.map((p) => p.id)).toEqual(['exemple', 'texte']);
    expect(a.counts.get('ex-s')).toBeGreaterThan(50);
    a.openSample();
    expect(a.engine!.ruleDefs.filter((r) => r.id === 'ex-s').length).toBe(1);
  });

  it('assistant : règles créées dans ce texte, avant la règle d’accents, sans rien appliquer', () => {
    const a = fresh();
    const before = a.stats.modified;
    const n = a.createRules([
      { kind: 'sub', cat: 'Graphie', from: 'y', to: 'i', pos: 'end' },
      { kind: 'lex', cat: 'Accents', choice: 'each' },
    ]);
    expect(n).toBe(2);
    const ids = a.engine!.ruleDefs.map((r) => r.id);
    const y = a.engine!.ruleDefs.find((r) => r.from === 'y')!;
    expect(y.prof).toBe('texte');
    expect(ids.indexOf(y.id)).toBeLessThan(ids.indexOf('ex-lex'));
    expect(a.engine!.ruleDefs[ids.length - 1].kind).toBe('lex');
    expect(a.stats.modified).toBe(before);
    expect(a.counts.get(y.id)).toBeGreaterThan(0);
  });

  it('portée : section et paragraphe', () => {
    const a = fresh();
    a.cur = 3;
    expect(a.scopes.map((s) => s.v)).toEqual(['all', 's0', 's2', 3]);
    const ch = a.doc!.blocks.findIndex((b) => b.text.startsWith('CHAPITRE III'));
    a.cur = ch + 1;
    expect(a.scopes.map((s) => s.v)).toEqual(['all', 's' + a.heads[3], 's' + a.heads[5], 's' + ch, ch + 1]);
    a.setScope(3);
    expect(a.counts.get('ex-s')!).toBeLessThan(a.engine!.counts().get('ex-s')!);
  });

  it('variante choisie mot par mot ; sans choix, rien n’est appliqué', () => {
    const a = fresh();
    a.openPreview('ex-a');
    const pv = a.preview!;
    expect(pv.kind).toBe('rule');
    expect(a.previewSelected()).toBe(0);
    const w = word(a, 'a');
    a.choosePreview(w, 0);
    a.applyPreview();
    expect(a.engine!.form(w)).toBe('à');
    expect(a.stats.modified).toBe(1);
  });

  it('correction à la main proposée ailleurs, appliquée en une opération', () => {
    const a = fresh();
    const w = word(a, 'meſme');
    a.setManual(w, 'même');
    expect(a.sug?.words.length).toBeGreaterThan(0);
    const n = a.sug!.words.length;
    a.previewSuggestion();
    a.applyPreview();
    const ops = a.engine!.journal;
    expect(ops[ops.length - 1].entries.length).toBe(n);
    a.undo(ops[ops.length - 1].id);
    expect(a.engine!.form(word(a, 'meſme', 1))).toBe('meſme');
  });

  it('éditeur : effet en direct, annulation sans trace, création', () => {
    const a = fresh();
    const before = a.engine!.ruleDefs.length;
    a.openEdit(null);
    a.patchEdit({ from: 'oy', to: 'oi', pos: 'end' });
    expect(a.liveEdit!.items.length).toBeGreaterThan(0);
    expect(a.pending.size).toBe(a.liveEdit!.items.length);
    a.closeEdit();
    expect(a.engine!.ruleDefs.length).toBe(before);
    a.openEdit(null);
    a.patchEdit({ from: 'oy', to: 'oi', pos: 'end' });
    a.saveEdit();
    expect(a.engine!.ruleDefs.length).toBe(before + 1);
    expect(a.preview?.kind).toBe('rule');
  });

  it('éditeur : une règle en cours n’est pas perdue par un clic ailleurs', () => {
    const a = fresh();
    a.openEdit(null);
    a.patchEdit({ from: 'oy', to: 'oi', pos: 'end' });
    a.select(word(a, 'meſme'));
    expect(a.edit).not.toBeNull();
    expect(a.notice).toMatch(/en cours d’écriture/);
    a.openPreview('ex-s');
    expect(a.edit?.r.from).toBe('oy');
    expect(() => a.adoptProfile(EXAMPLE_PROFILE, null)).toThrow();
    a.closeEdit();
    a.select(word(a, 'meſme'));
    expect(a.sel).toBe(word(a, 'meſme'));
  });

  it('aperçu ouvert : recalculé après une autre modification', () => {
    const a = fresh();
    a.openPreview('ex-s');
    const n = a.pending.size;
    a.setManual(word(a, 'eſt'), 'est');
    expect(a.pending.size).toBeLessThan(n);
    const ops = a.engine!.journal;
    a.undo(ops[ops.length - 1].id);
    expect(a.pending.size).toBe(n);
  });

  it('éditeur : vérifications et impact sur les mots déjà traités', () => {
    const a = fresh();
    a.openEdit(null, { kind: 'list', list: 'meſme = même' });
    a.saveEdit();
    a.applyPreview();
    const id = a.engine!.ruleDefs[a.engine!.ruleDefs.length - 1].id;
    a.openEdit(id);
    a.patchEdit({ list: 'meſme = mesme', ex: [{ a: 'meſme', b: 'même' }] });
    expect(a.checkExamples(a.edit!.r).bad).toBe(1);
    expect(a.editImpact[0]).toMatchObject({ orig: 'meſme', was: 'même', now: 'mesme' });
    a.closeEdit();
    expect(a.engine!.form(word(a, 'meſme'))).toBe('même');
  });

  it('règle de profil : copie dans le texte, l’originale désactivée ; annuler remet tout', () => {
    const a = fresh();
    a.openEdit('ex-s');
    expect(a.isLocked(a.edit!.r)).toBe(true);
    a.copyToText();
    expect(a.engine!.rule('ex-s')!.off).toBe(true);
    a.closeEdit();
    expect(a.engine!.rule('ex-s')!.off).toBe(false);
    a.openEdit('ex-s');
    a.copyToText();
    a.patchEdit({ exc: ['eſt'] });
    a.saveEdit();
    const ids = a.engine!.ruleDefs.map((r) => r.id);
    expect(ids[ids.indexOf('ex-s') + 1]).toMatch(/^t\d+$/);
  });

  it('relecture : relu, puis « à revoir » quand le bloc change', () => {
    const a = fresh();
    const b = 3;
    a.toggleReviewed(b);
    expect(a.review.get(b)).toBe('done');
    a.openPreview('ex-s');
    a.applyPreview();
    expect(a.review.get(b)).toBe('again');
    a.onlyTodo = true;
    expect(a.shown).toContain(b);
  });

  it('projet : enregistrement et reprise, relecture comprise', () => {
    const a = fresh();
    a.openPreview('ex-s');
    a.applyPreview();
    a.toggleReviewed(2);
    const data = JSON.parse(JSON.stringify(a.projectData()));
    const b = new Atelier();
    b.openProject(data);
    expect(b.stats).toEqual(a.stats);
    expect(b.review.get(2)).toBe('done');
    expect(b.profils.map((p) => p.id)).toEqual(['exemple', 'texte']);
  });

  it('mise à jour d’un profil depuis l’atelier', () => {
    const a = fresh();
    a.openPreview('ex-s');
    a.applyPreview();
    const v2 = saveProfile(a.engine!, { ...EXAMPLE_PROFILE.profil, version: '2' });
    v2.regles[0].exc = ['eſt'];
    const { plan, file } = a.planProfile(JSON.parse(JSON.stringify(v2)));
    expect(plan!.frozen.length).toBeGreaterThan(0);
    const before = a.engine!.form(word(a, 'eſt'));
    a.adoptProfile(file, plan);
    expect(a.engine!.form(word(a, 'eſt'))).toBe(before);
    expect(a.profils.find((p) => p.id === 'exemple')?.version).toBe('2');
  });

  it('recherche et navigation entre les propositions', () => {
    const a = fresh();
    a.q = 'mesme';
    expect(a.matches.length).toBeGreaterThan(1);
    a.jump('match', 1);
    expect(a.sel).toBe(a.matches[0]);
    a.jump('match', 1);
    expect(a.sel).toBe(a.matches[1]);
    a.jump('prop', 1);
    expect(a.props.list).toContain(a.sel);
  });
});
