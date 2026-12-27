import { describe, expect, it } from 'vitest';
import { analyse, CATALOG, compileRule, defaultSelection, formsOf, Lexicon, newCache, rulesFor, toKeep, worthIt, worthShowing, type Selection } from '../src/engine';
import { docFromSource } from '../src/io';

const LEX = new Lexicon(['est', 'avoir', 'avec', 'un', 'une', 'je', 'jamais', 'lui', 'point', 'doit', 'faisait', 'pensais', 'être', 'même', 'y', 'vouant', 'comme', 'âme', 'esprit', 'le', 'bon', 'sens', 'si', 'se', 'sont']);
const doc = (t: string) => docFromSource([{ role: 'p', runs: [{ t, f: '' }] }]);
const none = (): Selection => ({ chosen: new Map(), exc: new Map() });
const ev = (an: ReturnType<typeof analyse>, id: string, v = 0) => an.evals.get(id)![v];

describe('analyse du texte', () => {
  const d = doc('Le bon ſens eſt ſi auoir auec vn vne ie iamais luy y point doit faiſoit penſois eſtre meſme cõme vouant eſprit ame');

  it('caractères anciens et formes inconnues', () => {
    const an = analyse(d, LEX, [], none());
    expect(an.chars.map((c) => c.c)).toEqual(expect.arrayContaining(['ſ', 'õ']));
    expect(an.chars.find((c) => c.c === 'ſ')!.handled).toBe(true);
    expect(ev(an, 's-long').gains.map((x) => x.to)).toEqual(expect.arrayContaining(['sens', 'est', 'si']));
  });

  it('chaque proposition est mesurée après les précédentes retenues', () => {
    const s = none();
    // « eſtre » n'atteint « être » qu'avec ſ → s, puis le s muet, puis les accents
    expect(ev(analyse(d, LEX, [], s), 's-muet').gains.length).toBe(0);
    s.chosen.set('s-long', 0);
    const an = analyse(d, LEX, [], s);
    expect(ev(an, 's-muet').gains.map((x) => x.from)).toEqual(expect.arrayContaining(['estre', 'mesme']));
    // formes déjà correctes que la règle abîmerait : exceptions proposées
    expect(ev(an, 's-muet').losses.map((x) => x.from)).toEqual(expect.arrayContaining(['est']));
    expect(ev(an, 'uv-mid').gains.map((x) => x.to)).toEqual(expect.arrayContaining(['avoir', 'avec']));
    expect(ev(an, 'uv-mid').losses.map((x) => x.from)).toEqual(['vouant']);
  });

  it('versions : terminaisons ou partout, avec leur bilan', () => {
    const s = none();
    s.chosen.set('s-long', 0);
    const an = analyse(d, LEX, [], s);
    const [fins, partout] = an.evals.get('oi-ai')!;
    expect(fins.gains.map((x) => x.to)).toEqual(expect.arrayContaining(['faisait', 'pensais']));
    expect(fins.losses.map((x) => x.from)).toEqual(['doit']);
    expect(partout.losses.map((x) => x.from).sort()).toEqual(['doit', 'point']);
  });

  it('un mot qui garde un caractère ancien n’est jamais reconnu ; tilde au choix', () => {
    const an = analyse(d, LEX, [], none());
    expect(ev(an, 'tilde').gains[0]).toMatchObject({ from: 'cõme', to: 'comme' });
    expect(ev(an, 'tilde').losses).toEqual([]);
  });

  it('règles déjà écrites : appliquées d’abord, l’entrée est signalée', () => {
    const an = analyse(d, LEX, [{ id: 'x', kind: 'sub', from: 'ſ', to: 's' }], none());
    expect(an.present.has('s-long')).toBe(true);
    expect(ev(an, 's-muet').gains.length).toBeGreaterThan(0);
  });

  it('règles produites : exceptions, exemple et contre-exemple tirés du texte, vérifiés', () => {
    const s = none();
    s.chosen.set('s-long', 0);
    let an = analyse(d, LEX, [], s);
    s.chosen.set('uv-mid', 0);
    s.exc.set('uv-mid', new Set(ev(an, 'uv-mid').losses.map((x) => x.from.toLowerCase())));
    an = analyse(d, LEX, [], s);
    const rules = rulesFor(an, s);
    const uv = rules.find((r) => r.from === 'u')!;
    expect(uv.exc).toEqual(['vouant']);
    expect(uv.cex).toEqual(['vouant']);
    const c = compileRule({ ...uv, id: 'u' });
    for (const x of uv.ex ?? []) expect(formsOf(c, x.a, x.a)).toContain(x.b);
    for (const w of uv.cex ?? []) expect(formsOf(c, w, w)).toEqual([w]);
  });

  it('version à plusieurs remplacements : une seule règle, avec ceux qui touchent le texte', () => {
    const s = none();
    s.chosen.set('s-long', 0);
    s.chosen.set('tilde', 0);
    s.chosen.set('oi-ai', 0);
    let an = analyse(d, LEX, [], s);
    s.exc.set('oi-ai', new Set(ev(an, 'oi-ai').losses.map((x) => x.from.toLowerCase())));
    an = analyse(d, LEX, [], s);
    const rules = rulesFor(an, s);
    expect(rules.filter((r) => r.cat === 'Abréviations').map((r) => r.from)).toEqual(['õ']);
    const oit = rules.find((r) => r.from === 'oit')!;
    expect(oit.more).toEqual([{ from: 'ois', to: 'ais', pos: 'end' }]);
    expect(oit.exc).toEqual(['doit']);
    const c = compileRule({ ...oit, id: 'o' });
    expect(['faisoit', 'pensois', 'doit'].map((w) => c.fn(w, w, 0))).toEqual(['faisait', 'pensais', 'doit']);
  });

  it('oi prononcé ai : infinitifs en -noître et -paroître, sans toucher à croître ; « avoient » n’est pas protégé', () => {
    const lx = new Lexicon(['avait', 'avaient', 'avoient', 'doit', 'connaître', 'reconnaître', 'paraître', 'disparaître', 'croître', 'cloître']);
    const dd = doc('avoit avoient doit connoître reconnoitre paroiſtre diſparoistre croître cloître croiſtre');
    const s = defaultSelection(dd, lx, []);
    const an = analyse(dd, lx, [], s);
    const r = rulesFor(an, s).find((x) => x.from === 'oit')!;
    expect(r.exc).toEqual(['doit']);
    const c = compileRule({ ...r, id: 'o' });
    const got = ['avoit', 'avoient', 'doit', 'connoître', 'reconnoitre', 'paroistre', 'disparoistre', 'croître', 'cloître', 'croistre'].map((w) => c.fn(w, w, 0));
    expect(got).toEqual(['avait', 'avaient', 'doit', 'connaître', 'reconnaître', 'paraître', 'disparaître', 'croître', 'cloître', 'croistre']);
  });

  it('esperluette proposée ; une seconde analyse ne recrée pas les règles déjà écrites', () => {
    const lx = new Lexicon(['faisait', 'pensais', 'doit', 'et', 'comme']);
    const dd = doc('faisoit pensois doit & cõme');
    const s: Selection = { chosen: new Map([['oi-ai', 0], ['tilde', 0], ['amp', 0]]), exc: new Map([['oi-ai', new Set(['doit'])]]) };
    const an1 = analyse(dd, lx, [], s);
    expect(ev(an1, 'amp').gains[0]).toMatchObject({ from: '&', to: 'et' });
    const first = rulesFor(an1, s).map((r, i) => ({ ...r, id: 'r' + i }));
    expect(first.map((r) => r.from)).toEqual(['&', 'õ', 'oit']);
    const an2 = analyse(dd, lx, first, s);
    expect([...an2.present].sort()).toEqual(['amp', 'oi-ai', 'tilde']);
    expect(rulesFor(an2, s)).toEqual([]);
  });

  it('un mot moderne à ses accents près, rendu méconnaissable, compte comme abîmé', () => {
    const lex = new Lexicon(['prédictions', 'bénédiction', 'fruits', 'lit', 'faites']);
    const an = analyse(doc('fruicts lict faictes predictions benediction'), lex, [], none());
    const e = ev(an, 'ict');
    expect(e.gains.map((x) => x.to).sort()).toEqual(['faites', 'fruits', 'lit']);
    expect(e.losses.map((x) => x.from).sort()).toEqual(['benediction', 'predictions']);
    expect(e.others).toBe(0);
    // proposées en exceptions, la règle créée n'y touche pas
    const s = none();
    s.chosen.set('ict', 0);
    s.exc.set('ict', new Set(['predictions', 'benediction']));
    const r = rulesFor(analyse(doc('fruicts lict faictes predictions benediction'), lex, [], s), s).find((x) => x.from === 'ict')!;
    expect(r.exc?.sort()).toEqual(['benediction', 'predictions']);
  });

  it('relance : les mots corrigés à la main sont laissés de côté', () => {
    const d2 = doc('vn vne vn luy');
    const all = analyse(d2, LEX, [], none());
    expect(ev(all, 'vu-start').gainN).toBe(3);
    // le premier « vn » et « luy » ont été corrigés à la main
    const an = analyse(d2, LEX, [], none(), CATALOG, newCache(), new Set([0, 3]));
    expect(an.manual).toBe(2);
    expect(ev(an, 'vu-start').gainN).toBe(2);
    expect(ev(an, 'y-end').touched).toBe(0);
    expect(an.remaining.map((x) => x.orig)).not.toContain('luy');
  });

  it('mémoire : un changement en fin de liste ne recalcule pas le début', () => {
    const cache = newCache();
    const s = none();
    s.chosen.set('s-long', 0);
    const a1 = analyse(d, LEX, [], s, CATALOG, cache);
    s.chosen.set('y-end', 0);
    const a2 = analyse(d, LEX, [], s, CATALOG, cache);
    expect(a2.evals.get('uv-mid')).toBe(a1.evals.get('uv-mid'));
    expect(a2.evals.get('accents')).not.toBe(a1.evals.get('accents'));
    // même résultat qu'un calcul complet
    expect(JSON.stringify([...a2.evals])).toBe(JSON.stringify([...analyse(d, LEX, [], s).evals]));
  });

  it('proposition retenue d’office : des formes gagnées, pas trop d’exceptions', () => {
    expect(worthIt({ rules: [], touched: 3, touchedN: 3, gains: [{} as never], gainN: 5, losses: [{} as never, {} as never], lossN: 9, others: 0, othersEx: [], perRule: [1], exists: [false] })).toBe(true);
    expect(worthIt({ rules: [], touched: 3, touchedN: 3, gains: [{} as never], gainN: 5, losses: [{} as never, {} as never, {} as never], lossN: 3, others: 0, othersEx: [], perRule: [1], exists: [false] })).toBe(false);
  });

  it('au bout des propositions : rien d’abîmé d’office, les noms propres gardent leur graphie', () => {
    const lx = new Lexicon(['étaient', 'était', 'soient', 'majesté', 'sujet', 'être', 'même', 'fruits', 'nuit', 'moût', 'est']);
    const dd = doc('estoit estoient Maieſté suiet eſtre meſme fruicts nuit Descartes mout eſt');
    const s = defaultSelection(dd, lx, []);
    const an = analyse(dd, lx, [], s);
    const out = [...dd.wordForm].map((f) => an.finalForms[f]).join(' ');
    expect(out).toBe('etait etaient Majesté sujet etre meme fruits nuit Descartes mout est');
    expect(s.exc.get('ij-mid')).toContain('estoient');
    // montré avec les exceptions, et gardé dans la règle créée
    expect(toKeep(an, 'ij-mid', 0).map((x) => x.from)).toContain('estoient');
    const rules = rulesFor(an, s);
    expect(rules.find((r) => r.from === 'i' && r.before === 'v')!.exc).toContain('estoient');
    // « mout » n'est pas « moût » : la règle d'accents n'y touche pas
    expect(rules.find((r) => r.kind === 'lex')?.exc).toEqual(['mout']);
    expect(an.remaining.map((x) => x.from)).toContain('mout');
  });

  describe('moyen français', () => {
    const lx = new Lexicon(['un', 'haut', 'autre', 'eux', 'cieux', 'moule', 'que', 'qui', 'par', 'part', 'pour', 'tous', 'nous', 'comme', 'content', 'premier', 'et', 'trouver', 'servir', 'lui', 'nuit', 'doute', 'sous', 'avis', 'fait', 'faite', 'saint', 'acte', 'loin', 'poing', 'courage', 'enfants', 'dans', 'sans', 'cœur', 'vu', 'reçu', 'peu', 'deux', 'dus', 'mais', 'rois', 'aime', 'pays']);
    // réponses par défaut, puis formes obtenues
    const out = (t: string) => {
      const dd = doc(t);
      const s = defaultSelection(dd, lx, []);
      const an = analyse(dd, lx, [], s);
      return { s, an, words: [...dd.wordForm].map((f) => an.finalForms[f]).join(' ') };
    };

    it('consonnes muettes et graphies : les mots modernes restent intacts', () => {
      expect(out('ung hault aultre eulx cieulx moule').words).toBe('un haut autre eux cieux moule');
      expect(out('doubte soubz advis faict faicte sainct acte').words).toBe('doute sous avis fait faite saint acte');
      expect(out('loing poing couraige enfans dans cueur').words).toBe('loin poing courage enfants dans cœur');
      expect(out('mais roys ayme pays').words).toBe('mais rois aime pays');
    });

    it('abréviations : signes combinés, « et » tironien, choix de la variante d’après le lexique', () => {
      expect(out('⁊ q̃ qͥ ꝑ ꝑt noꝰ toꝰ ꝯme ꝯtent p̃mier').words).toBe('et que qui par part nous tous comme content premier');
      // une seule lettre et son signe : la majuscule ne s'étend pas à tout le mot
      expect(out('Qͥ Q̃ ⁊').words).toBe('Qui Que et');
      // lettres et tildes composés ou décomposés : mêmes règles
      for (const f of ['NFC', 'NFD']) expect(out('cõme cõtent Cõme'.normalize(f)).words).toBe('comme content Comme');
    });

    it('u et v : double u, u après consonne', () => {
      expect(out('trouuer seruir lui nuit').words).toBe('trouver servir lui nuit');
      expect(out('trouuer seruir luy').words).toBe('trouver servir lui');
    });

    it('graphie trompeuse : montrée, jamais retenue d’office ; les participes en -eu le sont', () => {
      const { s, an, words } = out('veu receu deus peu');
      expect(worthShowing(ev(an, 'eu-u'))).toBe(true);
      expect(s.chosen.has('eu-u')).toBe(false);
      expect(words).toBe('vu recu deus peu');
    });

    it('rien à gagner, ou bien plus à perdre : rien à montrer', () => {
      const { an } = out('dans sans mais pays deux');
      for (const e of CATALOG) expect(an.evals.get(e.id)!.some(worthShowing), e.id).toBe(false);
      const x = { rules: [], touched: 0, touchedN: 0, gains: [{} as never], gainN: 1, lossN: 9, others: 0, othersEx: [], perRule: [1], exists: [false] };
      expect(worthShowing({ ...x, losses: Array(8).fill({}) })).toBe(true);
      expect(worthShowing({ ...x, losses: Array(9).fill({}) })).toBe(false);
    });

    it('réponses par défaut en une passe : même mesure qu’un calcul complet', () => {
      const dd = doc('ung hault aultre doubte faict loing couraige enfans trouuer seruir roys');
      const c = newCache();
      const s = defaultSelection(dd, lx, [], CATALOG, c);
      expect(JSON.stringify([...analyse(dd, lx, [], s, CATALOG, c).evals])).toBe(JSON.stringify([...analyse(dd, lx, [], s).evals]));
      expect(rulesFor(analyse(dd, lx, [], s), s).length).toBeGreaterThan(8);
    });
  });

  describe('graphies longtemps oubliées', () => {
    const lx = new Lexicon(
      'votre maître tantôt aussi assez passer est reste esprit triste presque montrer vois crois sais joie voie aient pauvre ouvrage vue reçue queue loue faible connaissance connaître inconnu venger aventure prends attends hasard onze lois voix choix offense style trône avec néanmoins temps toujours fidèle courroux flamme jeter appeler ai aime hui le la passion'.split(' '),
    );
    const out = (t: string) => {
      const dd = doc(t);
      const s = defaultSelection(dd, lx, []);
      const an = analyse(dd, lx, [], s);
      return { dd, s, an, words: [...dd.wordForm].map((f) => an.finalForms[f]).join(' ') };
    };

    it('s muet après toute voyelle, même quand les mots modernes à protéger sont plus nombreux ; « ss » intact', () => {
      const { s, words } = out('voſtre maiſtre tantoſt monſtrer auſſi aſſez paſſer eſt reſte eſprit triſte preſque');
      expect(words).toBe('votre maitre tantot montrer aussi assez passer est reste esprit triste presque');
      expect([...s.exc.get('s-muet')!].sort()).toEqual(['esprit', 'est', 'presque', 'reste', 'triste']);
    });

    it('i’ devant apostrophe, jamais le chiffre romain', () => {
      const { an, s, words } = out('i’ay i’aime I’ay auiourd’huy tome I i’ay');
      expect(words.split(' ').filter((x) => x === 'j').length).toBe(3);
      expect(words).toContain('aujourd');
      // « I » sert ici autant de chiffre que d'élision : laissé à l'expert
      expect(words.split(' ').filter((x) => x === 'I').length).toBe(2);
      const r = rulesFor(an, s).find((x) => x.from === 'i' && x.pos === 'word')!;
      expect(r.cs).toBe('exact');
      expect(compileRule({ ...r, id: 'x' }).fn('I', 'I', 0)).toBe('I');
    });

    it('verbes, terminaisons et mots courants', () => {
      expect(out('voy croy sçay').words).toBe('vois crois sais');
      expect(out('joye voye ayent').words).toBe('joie voie aient');
      expect(out('pauure ouurage').words).toBe('pauvre ouvrage');
      expect(out('veuë receuë louë queuë').words).toBe('vue recue loue queue');
      expect(out('foible connoissance connoistre cognoistre incogneu').words).toBe('faible connaissance connaître connaître inconnu');
      expect(out('vanger avanture prens attens').words).toBe('venger aventure prends attends');
      expect(out('hazard onze loix voix choix offence stile throne').words).toBe('hasard onze lois voix choix offense style trone');
      expect(out('auecque neantmoins tems tousiours').words).toBe('avec néanmoins temps toujours');
      expect(out('paßion').words).toBe('passion');
    });

    it('consonnes doubles : une liste tirée du texte, sans les noms propres, qu’une relance ne recrée pas', () => {
      const { dd, an, s, words } = out('fidelle couroux flame jetter appeller aſſez Couroux Flater');
      expect(words).toBe('fidèle courroux flamme jeter appeler assez Courroux Flater');
      const rules = rulesFor(an, s).map((r, i) => ({ ...r, id: 'r' + i }));
      expect(rules.find((r) => r.name === 'Consonnes doubles ou simples')!.list!.split('\n')).toContain('couroux = courroux');
      expect(rulesFor(analyse(dd, lx, rules, s), s)).toEqual([]);
    });
  });
});
