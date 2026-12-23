import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildDoc, Engine, lexKey, Lexicon } from '../src/engine';

const bundled = () =>
  gunzipSync(readFileSync(fileURLToPath(new URL('../public/lexique/fr-grammalecte.txt.gz', import.meta.url))))
    .toString('utf8')
    .split('\n');

describe('Lexicon', () => {
  it('garde l’ordre donné dans une clé, quelle que soit la place de la forme sans accent', () => {
    const l = new Lexicon(['des', 'dès', 'dés', 'élève', 'eleve', 'élevé']);
    expect(l.variants('des')).toEqual(['dès', 'dés']);
    expect(l.variants('dez')).toEqual([]);
    expect(l.variants('eleue')).toEqual([]);
    expect(l.variants('éleve')).toEqual(['élève', 'eleve', 'élevé']);
    expect(l.maxVariants).toBe(3);
  });

  it('une clé à une seule forme, identique à la clé, reste trouvable (cét → cet)', () => {
    const l = new Lexicon(['cet', 'chat']);
    expect(l.variants('cét')).toEqual(['cet']);
    expect(l.variants('cet')).toEqual([]);
    expect(l.has('Chat')).toBe(true);
  });

  it('ignore les lignes de commentaire', () => {
    const l = new Lexicon(['# en-tête', 'a', 'à']);
    expect(l.size).toBe(2);
  });

  it('classe par fréquence si on la donne', () => {
    const l = new Lexicon(['ou', 'où'], new Map([['où', 10], ['ou', 5]]));
    expect(l.variants('ov')).toEqual([]);
    expect(l.variants('oü')).toEqual(['où', 'ou']);
  });
});

describe('lexique fourni (Grammalecte)', () => {
  const lex = new Lexicon(bundled());

  it('contient les formes courantes, fléchies', () => {
    expect(lex.size).toBeGreaterThan(400_000);
    for (const w of ['être', 'même', 'déjà', 'œuvre', 'évêque', 'mangeassions', 'aimassent', 'voilà']) expect(lex.has(w), w).toBe(true);
  });

  it('écarte noms propres, sigles et chiffres', () => {
    for (const w of ['descartes', 'françois', '1er', 'aujourd']) expect(lex.has(w), w).toBe(false);
  });

  it('formes composées : trait d’union, apostrophe', () => {
    for (const w of ['peut-être', 'au-dessus', 'aujourd\'hui', 'vis-à-vis']) expect(lex.has(w), w).toBe(true);
    expect(lex.compounds.get('peut etre')).toEqual(['peut-être']);
    expect(lex.compounds.get('aujourd hui')).toEqual(["aujourd'hui"]);
    // trois mots : hors des jonctions, qui en lient deux
    expect([...lex.compounds.values()].flat()).not.toContain('vis-à-vis');
  });

  it('variantes rangées par fréquence (Lexique 3)', () => {
    expect(lex.variants('des')[0]).toBe('dès');
    expect(lex.variants('ou')).toEqual(['où']);
    expect(lex.variants('pres')).toEqual(['près', 'prés']);
    expect(lex.variants('cét')).toEqual(['cet']);
  });

  it('la règle d’accents propose sur un texte ancien', () => {
    const doc = buildDoc([{ role: 'p', text: 'Il eſt venu aprés la premiere fois, & ce fut vn procés.' }]);
    const e = new Engine(doc, [{ id: 'lex', kind: 'lex' }], lex);
    const items = e.candidates('lex').items.map((it) => it.before + '→' + it.forms[0]);
    expect(items).toEqual(expect.arrayContaining(['aprés→après', 'premiere→première', 'procés→procès']));
    expect(items.some((x) => x.startsWith('Il→') || x.startsWith('venu→'))).toBe(false);
  });

  it('clés : même calcul que le script de construction', () => {
    const keys = new Set(bundled().filter((l) => l && !l.startsWith('#')).map(lexKey));
    expect(keys.size).toBe(425_196);
  });
});
