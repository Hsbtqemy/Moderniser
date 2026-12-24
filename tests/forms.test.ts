import { describe, expect, it } from 'vitest';
import { addForms, applyFormsMerge, docFromPlainText, EMPTY_FORMS, Engine, FORMS_RULE, formKey, formsRule, incoherences, Lexicon, planFormsMerge, textForms, type FormsTable, type RuleDef } from '../src/engine';
import { exportFormsTsv, readForms, saveProject, loadProject } from '../src/io';
import { Atelier } from '../src/app/state.svelte';

const table = (o: Record<string, string[]>): FormsTable => addForms(EMPTY_FORMS, Object.entries(o).map(([old, forms]) => ({ old, forms })));
const plain = (t: FormsTable) => Object.fromEntries([...t].map(([k, e]) => [k, e.forms]));
const bytes = (s: string) => new TextEncoder().encode(s);
const LEX = new Lexicon(['connaissance', 'votre', 'roi', 'même', 'à', 'a']);

function atelier(text: string, rules: RuleDef[] = [], title = 'Essai') {
  const a = new Atelier();
  a.lexicon = LEX;
  a.newProject(text.split('\n').map((t) => ({ role: 'p' as const, runs: [{ t, f: '' }] })), { title, file: 'essai' }, rules);
  return a;
}

describe('table', () => {
  it('clé : ni majuscule ni s long ; variantes réunies, sans doublon', () => {
    expect(formKey('Connoiſſance')).toBe('connoissance');
    const t = table({ connoiſſance: ['connaissance'], Connoissance: ['connaissance', 'connoissance'] });
    expect(plain(t)).toEqual({ connoissance: ['connaissance', 'connoissance'] });
  });

  it('refuse ce qui ne peut pas servir : plusieurs mots, forme vide, « / »', () => {
    expect(addForms(EMPTY_FORMS, [{ old: 'long temps', forms: ['longtemps'] }, { old: 'x', forms: [' '] }, { old: 'y', forms: ['a/b'] }]).size).toBe(0);
  });

  it('ajouter ne modifie pas la table de départ', () => {
    const t = table({ a: ['à'] });
    addForms(t, [{ old: 'a', forms: ['a'] }]);
    expect(plain(t)).toEqual({ a: ['à'] });
  });
});

describe('fichier', () => {
  it('aller et retour, textes compris', () => {
    const t = addForms(EMPTY_FORMS, [{ old: 'a', forms: ['à', 'a'], src: ['Discours ; 1637'] }, { old: 'roy', forms: ['roi'] }]);
    const back = readForms(bytes(exportFormsTsv(t)));
    expect(back.ignored).toBe(0);
    expect(plain(back.table)).toEqual(plain(t));
    expect(back.table.get('a')!.src).toEqual(['Discours , 1637']);
  });

  it('lit aussi « ancienne = moderne », un fichier de tableur (guillemets, UTF-16), et compte les lignes illisibles', () => {
    const r = readForms(bytes('\ufeffroy = roi\r\nlong temps = longtemps\r\n\r\nmeſme\t"même"\r\n'));
    expect(plain(r.table)).toEqual({ roy: ['roi'], mesme: ['même'] });
    expect(r.ignored).toBe(1);
    const s = '\ufeffroy\troi';
    const u16 = new Uint8Array(new Uint16Array([...s].map((c) => c.charCodeAt(0))).buffer);
    expect(plain(readForms(u16).table)).toEqual({ roy: ['roi'] });
    expect(() => readForms(bytes('rien'))).toThrow(/Aucune équivalence/);
  });
});

describe('fusion', () => {
  const mine = table({ roy: ['roi'], a: ['à', 'a'], foy: ['foi'] });
  const plan = planFormsMerge(mine, table({ roy: ['roy'], a: ['à'], loy: ['loi'] }));

  it('montre les nouvelles, les identiques et les désaccords', () => {
    expect(plan.added.map((e) => e.old)).toEqual(['loy']);
    expect(plan.same).toBe(1);
    expect(plan.conflicts).toEqual([{ old: 'roy', mine: ['roi'], theirs: ['roy'] }]);
  });

  it('sans choix, garde les formes en place ; sinon remplace ou réunit', () => {
    expect(plain(applyFormsMerge(mine, plan))).toEqual({ roy: ['roi'], a: ['à', 'a'], foy: ['foi'], loy: ['loi'] });
    expect(applyFormsMerge(mine, plan, new Map([['roy', 'theirs']])).get('roy')!.forms).toEqual(['roy']);
    expect(applyFormsMerge(mine, plan, new Map([['roy', 'both']])).get('roy')!.forms).toEqual(['roi', 'roy']);
    expect(plain(mine)).toEqual({ roy: ['roi'], a: ['à', 'a'], foy: ['foi'] });
  });
});

describe('formes du texte', () => {
  const S: RuleDef = { id: 's', kind: 'sub', from: 'ſ', to: 's' };
  const engine = (text: string, rules: RuleDef[] = []) => new Engine(docFromPlainText(text), rules, LEX);
  const all = (e: Engine, id: string) => e.applyCandidates(e.candidates(id));

  it('même forme modernisée de deux façons, s long et majuscule indifférents', () => {
    const e = engine('connoiſſance Connoissance connoissance');
    e.setManual(0, 'connaissance');
    e.setManual(1, 'Connaissance');
    expect(incoherences(textForms(e, EMPTY_FORMS, LEX), EMPTY_FORMS)).toEqual([]);
    e.setManual(2, 'connoissance');
    const [x] = incoherences(textForms(e, EMPTY_FORMS, LEX), EMPTY_FORMS);
    expect(x.old).toBe('connoissance');
    expect(x.variants.map((v) => [v.form, v.words])).toEqual([['connaissance', [0, 1]], ['connoissance', [2]]]);
  });

  it('un mot à mi-chemin ne compte pas ; la table admet, ou contredit', () => {
    const e = engine('eſtoit eſtoit', [S, { id: 'l', kind: 'list', list: 'eſtoit = était' }]);
    all(e, 's');
    expect(textForms(e, EMPTY_FORMS, LEX)).toEqual([]);
    e.apply('l', [{ w: 0 }]);
    expect(incoherences(textForms(e, EMPTY_FORMS, LEX), EMPTY_FORMS)).toEqual([]);
    // la seconde occurrence, laissée exprès, est tranchée à la main
    e.setManual(1, 'estoit');
    const tf = (t: FormsTable) => incoherences(textForms(e, t, LEX), t).length;
    expect(tf(EMPTY_FORMS)).toBe(1);
    expect(tf(table({ estoit: ['était', 'estoit'] }))).toBe(0);
    expect(tf(table({ estoit: ['estait'] }))).toBe(1);
  });

  it('variante « a → à / a » : le choix de garder « a » compte', () => {
    const e = engine('a a', [{ id: 'a', kind: 'sub', from: 'a', to: 'à / a', choice: 'each', pos: 'word' }]);
    e.apply('a', [{ w: 0, vi: 0 }, { w: 1, vi: 1 }]);
    expect(incoherences(textForms(e, EMPTY_FORMS, LEX), EMPTY_FORMS)[0].variants.map((v) => v.form)).toEqual(['à', 'a']);
  });

  it('lettrine et capitale égarée ne font pas un écart', () => {
    const e = engine('voſtre VOſtre voſtrE Voſtre', [S]);
    all(e, 's');
    expect(textForms(e, EMPTY_FORMS, LEX).map((t) => t.variants.map((v) => v.form))).toEqual([['vostre']]);
    e.setManual(1, 'Votre');
    expect(incoherences(textForms(e, EMPTY_FORMS, LEX), EMPTY_FORMS)[0].variants.map((v) => [v.form, v.words])).toEqual([['vostre', [0, 2, 3]], ['votre', [1]]]);
  });

  it('accent en un ou deux caractères : même forme', () => {
    const e = engine('coſté coſte\u0301', [S]);
    all(e, 's');
    expect(textForms(e, EMPTY_FORMS, LEX).map((t) => t.variants.length)).toEqual([1]);
  });

  it('mots joints laissés de côté', () => {
    const e = engine('celle cy', [{ id: 'y', kind: 'sub', from: 'y', to: 'i', pos: 'end' }, { id: 'j', kind: 'join', left: 'celle', right: 'ci' }]);
    all(e, 'y');
    all(e, 'j');
    expect(e.shown(0)).toBe('celle-ci');
    expect(textForms(e, EMPTY_FORMS, LEX)).toEqual([]);
  });

  it('règle : limitée aux mots du texte, avec leurs graphies', () => {
    const r = formsRule(table({ connoissance: ['connaissance'], roy: ['roi'], a: ['à', 'a'], est: ['est'] }), docFromPlainText('Connoiſſance connoissance a eſt'));
    expect(r.list!.split('\n')).toEqual(['a = à / a', 'connoissance = connaissance', 'connoiſſance = connaissance', 'eſt = est']);
  });
});

describe('atelier', () => {
  const last = (a: Atelier) => a.engine!.journal[a.engine!.journal.length - 1];

  it('d’un texte à l’autre : établir, proposer, vérifier l’aperçu, appliquer, annuler', () => {
    const a = atelier('Le Roy a connoiſſance', [], 'Premier');
    a.setManual(1, 'Roi');
    a.setManual(3, 'connaissance');
    a.establishWord(1);
    a.establishWord(3);
    expect(plain(a.forms)).toEqual({ roy: ['roi'], connoissance: ['connaissance'] });
    expect(a.forms.get('roy')!.src).toEqual(['Premier']);
    expect(a.isEstablished(1)).toBe(true);
    expect(a.isEstablished(0)).toBe(false);

    a.newProject([{ role: 'p', runs: [{ t: 'ROY ſans connoissance', f: '' }] }], { title: 'Second', file: 's' }, [{ id: 't1', kind: 'sub', from: 'y', to: 'i', pos: 'end' }]);
    a.openPreview(FORMS_RULE);
    expect(a.engine!.ruleDefs[0].id).toBe(FORMS_RULE);
    expect(a.preview?.kind === 'rule' && a.preview.ruleId).toBe(FORMS_RULE);
    expect(a.stats.modified).toBe(0); // rien d'appliqué
    a.applyPreview();
    expect([0, 1, 2].map((w) => a.engine!.form(w))).toEqual(['ROI', 'ſans', 'connaissance']);
    expect(a.counts.get('t1')).toBe(0); // forme fixée
    a.undo(last(a).id);
    expect(a.stats.modified).toBe(0);
  });

  it('forme à deux équivalents : rien sans choix', () => {
    const a = atelier('a a');
    a.establish([{ old: 'a', forms: ['à', 'a'] }]);
    a.openPreview(FORMS_RULE);
    expect(a.previewSelected()).toBe(0);
    a.choosePreview([1], 0);
    a.applyPreview();
    expect([a.engine!.form(0), a.engine!.form(1)]).toEqual(['a', 'à']);
  });

  it('table changée après coup : les mots déjà traités gardent leur forme', () => {
    const a = atelier('roy loy');
    a.establish([{ old: 'roy', forms: ['roi'] }]);
    a.openPreview(FORMS_RULE);
    a.applyPreview();
    a.removeForms('roy');
    a.establish([{ old: 'roy', forms: ['Roi'] }, { old: 'loy', forms: ['loi'] }]);
    a.openPreview(FORMS_RULE);
    expect(a.engine!.form(0)).toBe('roi');
    expect(a.notice).toMatch(/1 mot déjà traité garde/);
    expect(a.preview?.kind === 'rule' && a.preview.result.items.map((x) => x.after)).toEqual(['loi']);
    expect(a.engine!.ruleDefs.filter((r) => r.id === FORMS_RULE).length).toBe(1);
  });

  it('unifier : aperçu, majuscules gardées, corrections remplacées, une seule opération annulable', () => {
    const a = atelier('Connoiſſance connoiſſance connoiſſance');
    a.setManual(0, 'Connoissance');
    a.setManual(1, 'connoissance');
    a.setManual(2, 'connaissance');
    const [x] = incoherences(a.textForms(), a.forms);
    a.previewUnify(x.old, 'connaissance', x.variants.flatMap((v) => v.words));
    expect(a.preview?.kind === 'manual' && a.preview.words).toEqual([0, 1]);
    expect(a.pending.get(0)?.after).toBe('Connaissance');
    expect(a.engine!.form(0)).toBe('Connoissance');
    a.keepPreview([1], false);
    a.applyPreview();
    expect([0, 1, 2].map((w) => a.engine!.form(w))).toEqual(['Connaissance', 'connoissance', 'connaissance']);
    a.undo(last(a).id);
    expect(a.engine!.form(0)).toBe('Connoissance');
  });

  it('chaque changement de la table s’annule', () => {
    const a = atelier('roy');
    a.establish([{ old: 'roy', forms: ['roi'] }]);
    a.removeForms('roy');
    expect(a.forms.size).toBe(0);
    a.undoForms();
    expect(plain(a.forms)).toEqual({ roy: ['roi'] });
    a.undoForms();
    expect(a.forms.size).toBe(0);
    expect(a.canUndoForms).toBe(false);
  });

  it('projet repris : la règle tirée de la table et ses décisions suivent ; un nouveau texte ne la reprend pas', () => {
    const a = atelier('roy');
    a.establish([{ old: 'roy', forms: ['roi'] }]);
    a.openPreview(FORMS_RULE);
    a.applyPreview();
    const l = loadProject(JSON.parse(JSON.stringify(saveProject(a.engine!, { meta: a.meta, blocs: a.blocs }, a.profils))), LEX);
    expect(l.engine.form(0)).toBe('roi');
    a.newProject(a.blocs, a.meta, a.engine!.ruleDefs.map((r) => ({ ...r })), a.profils);
    expect(a.engine!.ruleDefs.map((r) => r.id)).toEqual([FORMS_RULE]);
    expect(a.stats.modified).toBe(0);
    expect(a.profils.map((p) => p.id)).toEqual(['texte']);
    expect(a.forms.size).toBe(1);
  });

  it('projet ouvert dans un autre navigateur : la règle et les mots restent, la table s’y ajoute', () => {
    const a = atelier('roy loy');
    a.establish([{ old: 'roy', forms: ['roi'] }]);
    a.openPreview(FORMS_RULE);
    a.applyPreview();
    const data = JSON.parse(JSON.stringify(a.projectData()));
    const b = new Atelier();
    b.lexicon = LEX;
    b.openProject(data);
    b.establish([{ old: 'loy', forms: ['loi'] }]);
    expect(b.engine!.rule(FORMS_RULE)!.def.list).toBe('loy = loi\nroy = roi');
    expect([b.engine!.form(0), b.engine!.manual(0)]).toEqual(['roi', undefined]);
    b.undoForms();
    expect(b.engine!.rule(FORMS_RULE)!.def.list).toBe('roy = roi');
  });

  it('la table se désactive dans un texte, et le reste quand elle change', () => {
    const a = atelier('roy loy');
    a.establish([{ old: 'roy', forms: ['roi'] }]);
    a.useForms(false);
    a.establish([{ old: 'loy', forms: ['loi'] }]);
    expect(a.formsRuleHere?.off).toBe(true);
    expect(a.props.list).toEqual([]);
    a.useForms(true);
    expect(a.props.list).toEqual([0, 1]);
  });

  it('les règles d’exemple ne suivent pas dans un autre texte', () => {
    const a = new Atelier();
    a.lexicon = LEX;
    a.openSample();
    expect(a.engine!.ruleDefs.length).toBeGreaterThan(0);
    a.newProject([{ role: 'p', runs: [{ t: 'roy', f: '' }] }], { title: 'Mien', file: 'm' }, a.engine!.ruleDefs.map((r) => ({ ...r })), a.profils);
    expect(a.engine!.ruleDefs).toEqual([]);
    expect(a.profils.map((p) => p.id)).toEqual(['texte']);
  });
});
