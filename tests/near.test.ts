import { describe, expect, it } from 'vitest';
import { docFromPlainText, Lexicon, nearForms, spellGap, spellKey, textFormKeys } from '../src/engine';

const lex = new Lexicon(['bon', 'bons', 'bonne', 'bonnes', 'bien', 'mer', 'roi', 'rois', 'grand', 'grande']);
const near = (text: string, modern: string[]) => nearForms(textFormKeys(docFromPlainText(text)), modern, lex);

describe('formes proches dans le texte', () => {
  it('même écriture simplifiée pour les graphies courantes', () => {
    for (const [old, mod] of [['bone', 'bonne'], ['roys', 'rois'], ['grant', 'grand'], ['hault', 'haut'], ['chevals', 'chevaux'], ['aultres', 'autres'], ['meſme', 'même'], ['faict', 'fait'], ['enfans', 'enfants'], ['ung', 'un'], ['auoir', 'avoir']])
      expect([old, spellKey(old)]).toEqual([old, spellKey(mod)]);
  });

  it('écart : une voyelle compte moins qu’une consonne, et la limite arrête le calcul', () => {
    expect(spellGap('bon', 'buen', 2)).toBe(1);
    expect(spellGap('bon', 'bot', 2)).toBe(1.25);
    expect(spellGap('bon', 'ton', 2)).toBe(Infinity);
  });

  it('relève les graphies, majuscules réunies, avec leur nombre et la première occurrence', () => {
    const r = near('Bone dame, bone gent. Li buens rois tient un ton.', ['bon', 'bonne']);
    expect(r.find((x) => x.form === 'bone')).toEqual({ form: 'bone', n: 2, w: 0, gaps: [0.5, 0] });
    expect(r.some((x) => x.form === 'ton' || x.form === 'dame')).toBe(false);
  });

  it('un mot moderne connu : écarté, ou après les autres', () => {
    expect(near('bien et bon', ['bon']).map((x) => x.form)).toEqual(['bon']);
    expect(near('mer', ['mur'])[0].gaps).toEqual([1]);
  });
});
