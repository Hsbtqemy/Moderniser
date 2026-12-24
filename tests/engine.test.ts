import { describe, expect, it } from 'vitest';
import { Engine, Lexicon, buildDoc, docFingerprint, sectionRange, type RuleDef } from '../src/engine';
import { START_RULES, demoLexicon, descartesDoc, findWord } from './helpers';

const withRule = (rules: RuleDef[], at: number, r: RuleDef) => [...rules.slice(0, at), r, ...rules.slice(at)];

describe('dépendances entre règles', () => {
  it('peuuent : u → v dépend de uu → uv placée plus haut', () => {
    const doc = descartesDoc();
    const rules = withRule(START_RULES, 2, { id: 'uu', kind: 'sub', from: 'uu', to: 'uv' });
    const e = new Engine(doc, rules, demoLexicon());
    const w = findWord(doc, 'peuuent');
    const it = e.candidates('r3').items.find((c) => c.w === w)!;
    expect(it.after).toBe('pevvent');
    expect(it.deps).toEqual(['uu → uv']);
    expect(it.depForm).toBe('peuvent');
    // une fois uu → uv appliquée, u → v ne propose plus rien pour ce mot
    e.apply('uu', [{ w }]);
    expect(e.form(w)).toBe('peuvent');
    expect(e.candidates('r3').items.some((c) => c.w === w)).toBe(false);
  });

  it('une règle n’attend que les règles du dessus : « en attente »', () => {
    const doc = buildDoc([{ role: 'p', text: 'eſtre' }]);
    const e = new Engine(doc, [
      { id: 's', kind: 'sub', from: 'ſ', to: 's' },
      { id: 'st', kind: 'sub', from: 'est', to: 'êt', pos: 'start' },
    ]);
    const res = e.candidates('st');
    expect(res.items).toHaveLength(0);
    expect(res.waiting).toBe(1);
  });
});

describe('toutes les règles à la fois', () => {
  const run = (text: string, rules: RuleDef[], words: string[]) => {
    const e = new Engine(buildDoc([{ role: 'p', text }]), rules, new Lexicon(words));
    return { e, items: e.overview().items };
  };
  it('forme au bout des règles ; la variante que le lexique connaît d’abord ; sinon, à choisir', () => {
    const { items } = run('cõme cõte a', [
      { id: 't', kind: 'sub', from: 'õ', to: 'on / om', choice: 'each' },
      { id: 'a', kind: 'sub', from: 'a', to: 'à / a', pos: 'word', choice: 'each' },
    ], ['comme', 'comte', 'conte', 'à', 'a']);
    expect(items.map((x) => [x.forms, x.each])).toEqual([[['comme', 'conme'], false], [['conte', 'comte'], true], [['à', 'a'], true]]);
  });
  it('liste définitive respectée ; jonction après les changements des deux mots', () => {
    const { e, items } = run('quoy que roy', [
      { id: 'l', kind: 'list', list: 'roy = roy' },
      { id: 'y', kind: 'sub', from: 'y', to: 'i', pos: 'end' },
      { id: 'j', kind: 'join', list: 'quoi que = quoique' },
    ], ['quoi', 'que', 'quoique']);
    expect(items.map((x) => x.after)).toEqual(['quoi']);
    e.applyCandidates(e.overview());
    expect(e.overview().items.map((x) => x.after)).toEqual(['quoique']);
    const op = e.applyCandidates(e.overview());
    expect(e.blockText(0)).toBe('quoique roy');
    expect(e.undo(op.id)).toEqual({ restored: 1, kept: 0 });
  });
});

describe('exceptions et règles du dessus', () => {
  const rules: RuleDef[] = [
    { id: 'es', kind: 'sub', from: 'es', to: 'e', after: 'c', exc: ['espece'] },
    { id: 'acc', kind: 'list', list: 'espece = espèce', final: false },
  ];
  it('un mot en exception ne dépend pas de la règle, et elle ne l’abîme pas au bout', () => {
    const e = new Engine(buildDoc([{ role: 'p', text: 'espece' }]), rules);
    const it = e.candidates('acc').items[0];
    expect(it).toMatchObject({ after: 'espèce', deps: [] });
    expect(e.tailForm('acc', 'espèce', 'espece', ['es'], 'espece')).toBe('espèce');
  });
});

describe('listes de formes définitives', () => {
  it('une règle placée plus bas ne touche pas une forme fixée par la liste', () => {
    const doc = descartesDoc();
    const rules = [...START_RULES, { id: 'e', kind: 'sub' as const, from: 'ê', to: 'e' }];
    const e = new Engine(doc, rules, demoLexicon());
    for (const id of ['r1', 'r4']) e.applyCandidates(e.candidates(id));
    const w = findWord(doc, 'meſme');
    expect(e.form(w)).toBe('même');
    const res = e.candidates('e');
    expect(res.items).toHaveLength(0);
    // 3 « meſme » et 2 « eſtre » ; « meſmes » n'est pas dans la liste
    expect(res.fixed).toBe(5);
    expect(e.chain(w).map((s) => s.to)).toEqual(['mesme', 'même']);
  });
});

describe('décisions de l’expert', () => {
  it('rien ne s’applique sans décision', () => {
    const doc = descartesDoc();
    const e = new Engine(doc, START_RULES, demoLexicon());
    expect(e.stats().modified).toBe(0);
    expect(e.blockText(0)).toBe(doc.blocks[0].text);
  });

  it('application partielle : les mots décochés restent tels quels', () => {
    const doc = descartesDoc();
    const e = new Engine(doc, START_RULES, demoLexicon());
    const res = e.candidates('r1');
    const keep = new Set([res.items[0].w]);
    e.applyCandidates(res, { excluded: keep });
    expect(e.form(res.items[0].w)).toBe(res.items[0].before);
    expect(e.form(res.items[1].w)).toBe(res.items[1].after);
    expect(e.candidates('r1').items.map((c) => c.w)).toEqual([res.items[0].w]);
  });

  it('variante choisie mot par mot', () => {
    const doc = buildDoc([{ role: 'p', text: 'il a dit a Pierre' }]);
    const e = new Engine(doc, [{ id: 'a', kind: 'sub', from: 'a', to: 'à / a', pos: 'word', choice: 'each' }]);
    const res = e.candidates('a');
    expect(res.items.map((c) => c.forms)).toEqual([['à', 'a'], ['à', 'a']]);
    // sans choix, rien n'est appliqué
    e.applyCandidates(res);
    expect(e.blockText(0)).toBe('il a dit a Pierre');
    e.applyCandidates(res, { choices: new Map([[res.items[0].w, 1], [res.items[1].w, 0]]) });
    expect(e.blockText(0)).toBe('il a dit à Pierre');
    expect(e.candidates('a').items).toHaveLength(0);
  });

  it('la correction à la main l’emporte et la règle la saute', () => {
    const doc = descartesDoc();
    const e = new Engine(doc, START_RULES, demoLexicon());
    const w = findWord(doc, 'eſt');
    e.setManual(w, 'est');
    expect(e.candidates('r1').skipped).toBe(1);
    expect(e.propositions(w)).toEqual([]);
    e.clearManual(w);
    expect(e.propositions(w).map((p) => p.label)).toEqual(['ſ → s']);
  });
});

describe('journal et annulation', () => {
  it('annule une opération', () => {
    const doc = descartesDoc();
    const e = new Engine(doc, START_RULES, demoLexicon());
    const op = e.applyCandidates(e.candidates('r1'));
    expect(op.entries.length).toBe(80);
    expect(e.undo(op.id)).toEqual({ restored: 80, kept: 0 });
    expect(e.stats().modified).toBe(0);
    expect(e.journal[0].undone).toBe(true);
  });

  it('n’écrase pas une décision prise depuis sur le même mot', () => {
    const doc = buildDoc([{ role: 'p', text: 'a a' }]);
    const e = new Engine(doc, [{ id: 'a', kind: 'sub', from: 'a', to: 'à / a', pos: 'word', choice: 'each' }]);
    const first = e.apply('a', [{ w: 0, vi: 0 }, { w: 1, vi: 0 }]);
    e.apply('a', [{ w: 1, vi: 1 }]);
    expect(e.undo(first.id)).toEqual({ restored: 1, kept: 1 });
    expect(e.blockText(0)).toBe('a a');
    expect(e.decisionsOf(1).get('a')).toBe(1);
  });

  it('annule une correction à la main', () => {
    const doc = buildDoc([{ role: 'p', text: 'vray' }]);
    const e = new Engine(doc, []);
    const op = e.setManual(0, 'vrai');
    expect(e.form(0)).toBe('vrai');
    e.undo(op.id);
    expect(e.form(0)).toBe('vray');
  });
});

describe('portée', () => {
  const doc = buildDoc([
    { role: 'head', level: 1, text: 'PREMIERE PARTIE' },
    { role: 'p', text: 'eſt eſt' },
    { role: 'head', level: 2, text: 'Sous-partie' },
    { role: 'p', text: 'eſt' },
    { role: 'head', level: 1, text: 'SECONDE PARTIE' },
    { role: 'p', text: 'eſt' },
  ]);
  it('section : du titre jusqu’au titre suivant de même niveau', () => {
    expect(sectionRange(doc, 0)).toEqual({ from: 0, to: 3 });
    expect(sectionRange(doc, 2)).toEqual({ from: 2, to: 3 });
    expect(sectionRange(doc, 4)).toEqual({ from: 4, to: 5 });
  });
  it('les candidats respectent la portée', () => {
    const e = new Engine(doc, [{ id: 's', kind: 'sub', from: 'ſ', to: 's' }]);
    expect(e.candidates('s').items).toHaveLength(4);
    expect(e.candidates('s', sectionRange(doc, 0)).items).toHaveLength(3);
    expect(e.candidates('s', { from: 5, to: 5 }).items).toHaveLength(1);
  });
});

describe('propositions et parcours', () => {
  it('fiche du mot', () => {
    const doc = descartesDoc();
    const e = new Engine(doc, START_RULES, demoLexicon());
    const w = findWord(doc, 'connoiſſance');
    const props = e.propositions(w);
    expect(props.map((p) => p.label)).toEqual(['ſ → s', 'Dictionnaire de formes']);
    expect(props[1].forms).toEqual(['connaissance', 'connoissance']);
    expect(e.wordsWithPropositions().length).toBeGreaterThan(100);
  });
});

describe('enregistrement', () => {
  it('reprend un état enregistré', () => {
    const doc = descartesDoc();
    const fp = docFingerprint(doc);
    const e = new Engine(doc, START_RULES, demoLexicon());
    e.applyCandidates(e.candidates('r1'));
    e.setManual(findWord(doc, 'vray'), 'vrai');
    const state = JSON.parse(JSON.stringify(e.exportState(fp)));
    const e2 = new Engine(descartesDoc(), START_RULES, demoLexicon());
    e2.importState(state, fp);
    expect(doc.blocks.map((_, b) => e2.blockText(b))).toEqual(doc.blocks.map((_, b) => e.blockText(b)));
    expect(e2.journal).toHaveLength(2);
    // la suite de la numérotation des opérations continue
    expect(e2.apply('r2', []).id).toBe(3);
  });
  it('refuse un état fait sur un autre texte', () => {
    const doc = descartesDoc();
    const e = new Engine(doc, START_RULES);
    const state = e.exportState(docFingerprint(doc));
    const other = buildDoc([{ role: 'p', text: 'autre texte' }]);
    expect(() => new Engine(other, START_RULES).importState(state, docFingerprint(other))).toThrow(/autre texte/);
  });
  it('refuse deux règles de même identifiant', () => {
    expect(() => new Engine(descartesDoc(), [START_RULES[0], START_RULES[0]])).toThrow(/double/);
  });
});

describe('décompte rapide', () => {
  it('donne le même nombre que l’aperçu complet, à chaque étape', () => {
    const doc = descartesDoc();
    const rules = withRule(START_RULES, 2, { id: 'uu', kind: 'sub', from: 'uu', to: 'uv' });
    const e = new Engine(doc, rules, demoLexicon());
    const check = () => {
      const c = e.counts();
      for (const r of e.rules) expect([r.id, c.get(r.id)]).toEqual([r.id, e.candidates(r.id).items.length]);
      const half = { from: 0, to: 1 };
      const ch = e.counts(half);
      for (const r of e.rules) expect([r.id, ch.get(r.id)]).toEqual([r.id, e.candidates(r.id, half).items.length]);
    };
    check();
    e.setManual(findWord(doc, 'eſt'), 'est');
    for (const r of e.rules) {
      const res = e.candidates(r.id);
      // un mot sur deux seulement, pour mélanger les décisions
      e.applyCandidates(res, { excluded: new Set(res.items.filter((_, i) => i % 2).map((x) => x.w)) });
      check();
    }
  });
});
