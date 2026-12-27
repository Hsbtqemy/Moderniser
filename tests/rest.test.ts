import { describe, expect, it } from 'vitest';
import { Atelier } from '../src/app/state.svelte';
import { ALL_RULES, buildDoc, Engine, isModern, Lexicon, formsToCheck, type RuleDef } from '../src/engine';

const LEX = new Lexicon("il est le les des l d de un roi étoile dévotion aujourd'hui autre et à bon peut-être peut être grande maison église".split(' '));
const S: RuleDef = { id: 's', kind: 'sub', from: 'ſ', to: 's', prof: 'texte' };
const engine = (text: string, rules: RuleDef[] = []) => new Engine(buildDoc(text.split('\n').map((t) => ({ role: 'p' as const, text: t }))), rules, LEX);
const keys = (e: Engine) => formsToCheck(e, LEX).map((r) => r.key);

function atelier(text: string, rules: RuleDef[] = []) {
  const a = new Atelier();
  a.lexicon = LEX;
  a.newProject(text.split('\n').map((t) => ({ role: 'p' as const, runs: [{ t, f: '' }] })), { title: 'Essai', file: 'essai' }, rules);
  return a;
}

describe('mots à vérifier', () => {
  it('lexique pris au pied de la lettre : un accent manquant compte', () => {
    expect(isModern(LEX, 'devotion')).toBe(false);
    expect(isModern(LEX, 'Dévotion')).toBe(true);
    expect(isModern(LEX, 'EGLISE')).toBe(true);
    expect(isModern(LEX, 'l’autre')).toBe(true);
    expect(isModern(LEX, 'l’autrre')).toBe(false);
    expect(isModern(LEX, 'XIV')).toBe(true);
    expect(isModern(LEX, 'eſt')).toBe(false);
  });

  it('un composé du lexique est reconnu, même coupé en deux mots', () => {
    expect(keys(engine('aujourd’hui le roi'))).toEqual([]);
    expect(keys(engine('hui le roi'))).toEqual(['hui']);
  });

  it('une ligne par forme, la plus fréquente d’abord ; majuscules à part', () => {
    const u = formsToCheck(engine('Moult le zorg, moult le abé. Philothée'), LEX);
    expect(u.map((r) => [r.key, r.words.length, r.name])).toEqual([
      ['moult', 2, false],
      ['abé', 1, false],
      ['philothée', 1, true],
      ['zorg', 1, false],
    ]);
  });

  it('la forme actuelle fait foi ; un mot corrigé à la main n’y est plus', () => {
    const e = engine('il eſt eſtoille', [S]);
    expect(keys(e)).toEqual(['eſt', 'eſtoille']);
    e.applyCandidates(e.candidates('s'));
    expect(keys(e)).toEqual(['estoille']);
    const op = e.setManual(2, 'estoile');
    expect(keys(e)).toEqual([]);
    e.undo(op.id);
    expect(keys(e)).toEqual(['estoille']);
  });

  it('graphie ancienne que le lexique connaît : à part, avec la forme attendue', () => {
    const lex = new Lexicon('le la les teste tête nôtre notre i j il ai et est'.split(' '));
    const e = new Engine(buildDoc([{ role: 'p', text: 'Teste et teste ; i’ai le nôtre et nôtre teste, i est' }]), [], lex);
    expect(formsToCheck(e, lex).map((r) => [r.key, r.words.length, r.old])).toEqual([
      ['teste', 3, ['tête']],
      ['i', 1, ['j']],
      ['nôtre', 1, ['notre']],
    ]);
  });

  it('portée limitée', () => {
    expect(formsToCheck(engine('moult\nzorg'), LEX, { from: 1, to: 1 }).map((r) => r.key)).toEqual(['zorg']);
  });

  it('sans lexique, rien n’est jugé', () => {
    expect(formsToCheck(engine('moult'), new Lexicon([]))).toEqual([]);
  });
});

describe('liste de l’atelier', () => {
  it('ce qu’une règle change encore est à part', () => {
    const a = atelier('il eſt moult Philothée', [S]);
    expect(a.rest.waiting.map((r) => r.key)).toEqual(['eſt']);
    expect(a.rest.todo.map((r) => r.key)).toEqual(['moult']);
    expect(a.rest.names.map((r) => r.key)).toEqual(['philothée']);
    expect(a.rest.n).toBe(3);
    a.openPreview(ALL_RULES);
    a.applyPreview();
    expect(a.rest.waiting).toEqual([]);
    expect(a.rest.n).toBe(2);
  });

  it('corriger une ligne : une seule opération, la majuscule de chaque mot, et tout s’annule', () => {
    const a = atelier('Estoille et estoille et estoille');
    const r = a.rest.todo[0];
    const id = a.correctRest(r.words.slice(0, 2), 'étoile')!;
    expect([0, 2, 4].map((w) => a.engine!.form(w))).toEqual(['Étoile', 'étoile', 'estoille']);
    expect(a.rest.todo[0].words).toEqual([4]);
    a.undo(id);
    expect(a.rest.todo[0].words).toEqual([0, 2, 4]);
  });

  it('garder tel quel : le texte ne change pas, le choix suit le projet', () => {
    const a = atelier('il est moult');
    a.keepForms(['moult'], true);
    expect(a.rest.n).toBe(0);
    expect(a.rest.kept.map((r) => r.key)).toEqual(['moult']);
    expect(a.stats.manual).toBe(0);
    const b = new Atelier();
    b.lexicon = LEX;
    b.openProject(JSON.parse(JSON.stringify(a.projectData())));
    expect(b.rest.kept.map((r) => r.key)).toEqual(['moult']);
    b.keepForms(['moult'], false);
    expect(b.rest.todo.map((r) => r.key)).toEqual(['moult']);
  });

  it('la liste ouverte, Entrée n’applique pas un aperçu caché', () => {
    const a = atelier('il eſt', [S]);
    a.openPreview(ALL_RULES);
    expect(a.previewShown()).toBe(true);
    a.openRest();
    expect(a.previewShown()).toBe(false);
  });
});
