import { describe, expect, it } from 'vitest';
import { Atelier } from '../src/app/state.svelte';
import { EXAMPLE_PROFILE, sampleBlocks, SAMPLE_NAME } from '../src/app/sample';
import { saveProfile } from '../src/io';
import { gridRule, Lexicon, ALL_RULES, ruleFromCorrection, type GridDef } from '../src/engine';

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
    a.keepPreview([word(a, 'eſt')], false);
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

  it('nouvelle règle : placée avant la règle d’accents ; une règle d’accents va en dernier', () => {
    const a = fresh();
    a.openEdit(null);
    const ids = () => a.engine!.ruleDefs.map((r) => r.id);
    const id = a.edit!.id;
    expect(ids().indexOf(id)).toBe(ids().indexOf('ex-lex') - 1);
    a.patchEdit({ kind: 'lex' });
    expect(ids().at(-1)).toBe(id);
    a.patchEdit({ kind: 'sub' });
    expect(ids().indexOf(id)).toBe(ids().indexOf('ex-lex') - 1);
    a.closeEdit();
    expect(ids()).not.toContain(id);
  });

  it('toutes les règles en un aperçu : appliqué et annulé en une opération, puis ce qui reste à trancher', () => {
    const a = fresh();
    a.lexicon = new Lexicon(['avoir', 'avec', 'est', 'à', 'a']);
    a.openPreview(ALL_RULES);
    const pv = () => (a.preview?.kind === 'rule' ? a.preview : null);
    const w = word(a, 'auoir');
    expect(pv()!.result.items.find((x) => x.w === w)).toMatchObject({ before: 'auoir', forms: ['avoir'], each: false });
    const n = a.previewSelected();
    a.applyPreview();
    expect(a.engine!.form(w)).toBe('avoir');
    expect(a.engine!.form(word(a, 'eſt'))).toBe('est');
    expect(a.stats.modified).toBe(n);
    expect(a.engine!.journal.length).toBe(1);
    // « a » attend un choix : l'aperçu reste ouvert dessus
    expect(pv()!.result.items.length).toBeGreaterThan(0);
    expect(pv()!.result.items.every((x) => x.each)).toBe(true);
    expect(a.applyFromKey(false)).toBe(false);
    a.choosePreview(pv()!.result.items.map((x) => x.w), 1);
    a.applyPreview();
    expect(a.preview).toBeNull();
    expect(a.props.list.length).toBe(0);
    expect(a.engine!.undo(a.engine!.journal[0].id)).toEqual({ restored: n, kept: 0 });
    a.touch();
    expect(a.stats.modified).toBe(0);
  });

  it('toutes les règles : un mot connu qui ne le serait plus est décoché', () => {
    const a = new Atelier();
    a.newProject([{ role: 'p', runs: [{ t: 'louer auoir', f: '' }] }], { title: 't', file: 't' }, [{ id: 'uv', prof: 'texte', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v' }]);
    a.lexicon = new Lexicon(['louer', 'avoir']);
    a.openPreview(ALL_RULES);
    expect(a.previewSelected()).toBe(1);
    a.applyPreview();
    expect(a.engine!.form(0)).toBe('louer');
    expect(a.preview).toBeNull();
  });

  it('grille de paradigme : gardée à la réouverture et dans le profil, abandonnée si la liste est modifiée', () => {
    const a = fresh();
    const grid: GridDef = { kind: 'adj', rows: { fs: { old: 'bone', mod: 'bonne' } } };
    a.openEdit(null, { kind: 'list' });
    a.patchEdit(gridRule(grid));
    const id = a.edit!.id;
    a.saveEdit();
    a.openEdit(id);
    expect(a.edit!.r.grid).toEqual(grid);
    const p = saveProfile(a.engine!, a.profils.find((x) => x.id === 'texte')!);
    expect(p.regles.find((r) => r.id === id)!.grid).toEqual(grid);
    a.patchEdit({ list: 'bone = bonne', grid: undefined });
    expect('grid' in a.edit!.r).toBe(false);
  });

  it('Entrée : pas d’application d’un aperçu caché, tout juste ouvert, ou par touche tenue', () => {
    const a = fresh();
    a.openPreview('ex-s');
    expect(a.applyFromKey(false)).toBe(false); // ouvert à l'instant
    a.previewAt = 0;
    expect(a.applyFromKey(true)).toBe(false); // touche tenue
    a.side = { kind: 'export' };
    expect(a.applyFromKey(false)).toBe(false); // caché par un panneau
    a.side = null;
    a.rightOpen = false;
    expect(a.applyFromKey(false)).toBe(false); // volet replié
    a.rightOpen = true;
    expect(a.applyFromKey(false)).toBe(true);
    expect(a.counts.get('ex-s')).toBe(0);
    expect(a.preview).toBeNull();
    expect(a.applyFromKey(false)).toBe(false);
  });

  it('aperçu : changements sans mot connu au bout des règles ; ceux qui abîment un mot, décochables d’un coup', () => {
    const a = fresh();
    a.lexicon = new Lexicon(['avoir', 'avec', 'diverses', 'ceux', 'louer']);
    a.openPreview('ex-uv');
    const dead = a.deadEnds();
    const at = (t: string) => word(a, t);
    // inconnu de toute façon : signalé, pas « abîmé »
    expect(dead.get(at('prouue'))).toEqual({ end: 'provve', damage: false });
    expect(dead.has(at('auoir'))).toBe(false);
    // ſ → s placée plus haut, pas encore appliquée : prise en compte
    expect(dead.has(at('diuerſes'))).toBe(false);
    expect(a.deadEnds()).toBe(dead); // même aperçu : pas recalculé
    const n = a.previewSelected();
    a.excludeDamage();
    expect(a.previewSelected()).toBe(n - [...dead.values()].filter((d) => d.damage).length);
    // sans lexique, rien n'est jugé
    a.lexicon = new Lexicon([]);
    expect(a.deadEnds().size).toBe(0);
  });

  it('aperçu : un changement qui abîme un mot connu', () => {
    const a = new Atelier();
    a.newProject([{ role: 'p', runs: [{ t: 'louer auoir', f: '' }] }], { title: 't', file: 't' }, [{ id: 'uv', prof: 'texte', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v' }]);
    a.lexicon = new Lexicon(['louer', 'avoir']);
    a.openPreview('uv');
    expect([...a.deadEnds().values()]).toEqual([{ end: 'lover', damage: true }]);
    a.excludeDamage();
    expect(a.previewSelected()).toBe(1);
  });

  it('règle tirée d’une correction : l’écart, à sa place dans le mot', () => {
    expect(ruleFromCorrection('roy', 'roi')).toMatchObject({ kind: 'sub', from: 'y', to: 'i', pos: 'end' });
    expect(ruleFromCorrection('Roy', 'Roi')).toMatchObject({ from: 'y', to: 'i', ex: [{ a: 'Roy', b: 'Roi' }] });
    expect(ruleFromCorrection('esté', 'été')).toMatchObject({ from: 'es', to: 'é', pos: 'start' });
    expect(ruleFromCorrection('mesme', 'mesmes')).toMatchObject({ from: 'e', to: 'es', pos: 'end' });
    expect(ruleFromCorrection('teste', 'tete')).toMatchObject({ from: 's', to: '' });
    expect(ruleFromCorrection('teste', 'tete')?.pos).toBeUndefined();
    expect(ruleFromCorrection('lettre', 'lettres')).toMatchObject({ from: 'e', to: 'es', pos: 'end' });
    expect(ruleFromCorrection('vn', 'un')).toMatchObject({ from: 'v', to: 'u', pos: 'start' });
    expect(ruleFromCorrection('&', 'et')).toMatchObject({ from: '&', to: 'et', pos: 'word' });
    expect(ruleFromCorrection('auecques', 'avec', 'auecques')).toEqual({ kind: 'list', cat: 'Graphie', list: 'auecques = avec' });
    expect(ruleFromCorrection('paris', 'Paris')?.kind).toBe('list');
    expect(ruleFromCorrection('roi', 'roi')).toBeNull();
    // la casse change hors de l'écart : une liste, qui la garde
    expect(ruleFromCorrection('sainct-esprit', 'Saint-Esprit')).toEqual({ kind: 'list', cat: 'Graphie', list: 'sainct-esprit = Saint-Esprit' });
    // la règle ouverte dans l'éditeur passe sa propre vérification
    const a = fresh();
    a.openEdit(null, ruleFromCorrection('mesme', 'même')!);
    expect(a.edit!.r).toMatchObject({ from: 'es', to: 'ê' });
    expect(a.checkExamples(a.edit!.r).bad).toBe(0);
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
    a.choosePreview([w], 0);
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
    const id = a.engine!.ruleDefs.find((r) => r.list === 'meſme = même')!.id;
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
