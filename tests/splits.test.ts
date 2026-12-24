import { describe, expect, it } from 'vitest';
import { analyse, buildDoc, defaultSelection, Engine, findJoins, findSplits, isKnownWord, joinRules, Lexicon, rulesFor, splitRules, writesSolid, type RuleDef } from '../src/engine';

const lex = new Lexicon(
  "il ils elle le la les un une autre autres en on et est était étaient avait avaient qui que quelle quelles net cet sil enfant enfants évêque dedans vint dit homme lune dune loin nos armes entrer entrèrent entraient avec grand donc nantes prit âme lame avoir".split(' '),
);
const docOf = (text: string) => buildDoc([{ role: 'p', text }]);
const SOLID = 'Il dit quil vint et quilz nauoient lautre enfant ; lenfant nest dedens, dun homme. Cest quelle lune ? auoir auoient ';

function propose(text: string, existing: RuleDef[] = []) {
  const doc = docOf(text);
  const sel = defaultSelection(doc, lex, existing);
  const an = analyse(doc, lex, existing, sel);
  return { doc, an, sel, ev: findSplits(doc, lex, an) };
}
const lines = (xs: ReadonlyArray<{ from: string; forms: readonly string[] }>) => xs.map((x) => x.from + ' = ' + x.forms.join(' / ')).sort();

describe('mots collés', () => {
  it('coupe les mots grammaticaux et les mots inconnus faits d’une élision', () => {
    const { ev } = propose(SOLID);
    expect(lines(ev.sure)).toEqual(["dun = d'un", "lautre = l'autre", "lenfant = l'enfant", "nauoient = n'avaient", "nest = n'est", "quil = qu'il", "quilz = qu'ils"]);
  });

  it('laisse au choix ce qui se lit aussi d’un seul tenant', () => {
    const { ev } = propose(SOLID);
    expect(lines(ev.each)).toEqual(["cest = c'est / cet", "lune = l'une / lune", "quelle = qu'elle / quelle"]);
  });

  it('ne coupe pas une vieille graphie d’un mot moderne', () => {
    expect(propose(SOLID + 'doncques dedens').ev.sure.some((x) => /^(dedens|doncques)$/.test(x.from))).toBe(false);
  });

  it('ne propose que les cas évidents dans un texte qui écrit l’apostrophe', () => {
    const text = "Il dit qu'il vint, l'autre d'un homme, l'enfant n'est, qu'on dit qu'il prit la lune ; quelle armes d'un, l'un d'autre. ".repeat(2) + 'quil lenfant cest lune';
    expect(writesSolid(docOf(text))).toBe(false);
    const { ev } = propose(text);
    expect(lines(ev.sure)).toEqual(["quil = qu'il"]);
    expect(ev.each).toEqual([]);
  });

  it('« quan », « kan » : quand, pas « qu’en »', () => {
    expect(propose(SOLID + 'quan kan').ev.sure.some((x) => /an$/.test(x.from))).toBe(false);
  });

  it('laisse de côté les mots corrigés à la main', () => {
    const { doc, an } = propose(SOLID);
    const w = doc.wordForm.findIndex((f) => doc.forms[f] === 'quil');
    expect(findSplits(doc, lex, an, new Set([w])).sure.some((x) => x.from === 'quil')).toBe(false);
  });

  it('les règles créées coupent le texte, et l’analyse relancée ne propose plus rien', () => {
    const { doc, an, sel, ev } = propose(SOLID + 'Lautre QUIL');
    const rules = [...splitRules(ev, { sure: true, each: true }), ...rulesFor(an, sel), ...joinRules(findJoins(doc, lex, an.finalForms), { sure: true, each: true })].map((r, i) => ({ ...r, id: 'r' + i, prof: 'texte' }));
    const e = new Engine(doc, rules, lex);
    const pv = e.candidates('r0');
    const got = new Map(pv.items.map((x) => [x.before, x.forms[0]]));
    expect(got.get('Lautre')).toBe("L'autre");
    expect(got.get('QUIL')).toBe("QU'IL");
    expect(got.get('nauoient')).toBe("n'avaient");
    const again = propose(SOLID + 'Lautre QUIL', rules);
    expect([...again.ev.sure, ...again.ev.each]).toEqual([]);
    expect(again.an.remaining.map((x) => x.from).filter((x) => x.includes("'"))).toEqual([]);
  });

  it('« nest » est protégé du s muet', () => {
    const { an } = propose(SOLID);
    for (const evs of an.evals.values()) for (const e of evs) expect(e.gains.some((x) => x.from === 'nest')).toBe(false);
  });

  it('un mot élidé est connu si le mot qui suit l’est', () => {
    expect(isKnownWord(lex, "l'autre")).toBe(true);
    expect(isKnownWord(lex, 'Qu’il')).toBe(true);
    expect(isKnownWord(lex, "l'xyz")).toBe(false);
    expect(isKnownWord(lex, "l'grand")).toBe(false);
  });
});
