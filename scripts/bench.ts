/**
 * Test de volume du moteur sur le corpus FreEM Norm complet.
 *
 * Le corpus n'est pas dans le dépôt. Pour le récupérer :
 *   git clone --depth 1 https://github.com/FreEM-corpora/FreEMnorm corpus/freemnorm
 * puis :
 *   npm run bench
 *   npm run bench -- --corpus chemin/vers/corpus --lexique chemin/vers/formes.txt --repeat 2
 *
 * Le lexique est facultatif : un fichier de formes modernes, une par ligne.
 * Sans lui, on utilise le petit lexique d'essai.
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Engine, Lexicon, buildDoc, docFingerprint, findJoins, type Block, type RuleDef } from '../src/engine';

const args = process.argv.slice(2);
const opt = (name: string, def: string) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const corpusDir = opt('corpus', 'corpus/freemnorm/corpus');
const lexPath = opt('lexique', 'tests/fixtures/lexique-demo.txt');
const repeat = Number(opt('repeat', '1'));

if (!existsSync(corpusDir)) {
  console.error('Corpus introuvable : ' + corpusDir);
  console.error('Récupérez-le avec : git clone --depth 1 https://github.com/FreEM-corpora/FreEMnorm corpus/freemnorm');
  process.exit(1);
}

const RULES: RuleDef[] = [
  { id: 'r1', kind: 'sub', from: 'ſ', to: 's' },
  { id: 'r2', kind: 'sub', from: '&', to: 'et', pos: 'word' },
  { id: 'uu', kind: 'sub', from: 'uu', to: 'uv' },
  { id: 'r3', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v' },
  { id: 'vn', kind: 'sub', from: 'v', to: 'u', pos: 'start', after: 'c' },
  { id: 'oy', kind: 'sub', from: 'oy', to: 'oi', pos: 'end' },
  { id: 'ay', kind: 'sub', from: 'ay', to: 'ai', pos: 'end' },
  { id: 'oit', kind: 'sub', from: 'oit', to: 'ait', pos: 'end' },
  { id: 'r5', kind: 'sub', from: 'a', to: 'à / a', choice: 'each', pos: 'word' },
  { id: 'r4', kind: 'list', name: 'Dictionnaire de formes', list: 'meſme = même\neſtre = être\neſgale = égale\nconnoiſſance = connaissance / connoissance\nvray = vrai\nmoy = moi\ntoy = toi\nfoy = foi\nloy = loi\nroy = roi' },
  { id: 'r6', kind: 'lex', choice: 'each', exc: ['des', 'a'] },
  { id: 'j1', kind: 'join', list: 'long temps = longtemps\nlors que = lorsque\npuis que = puisque\nau dessus = au-dessus\nlui meme = lui-même\nen suite = ensuite' },
  { id: 'j2', kind: 'join', list: 'peut etre = peut-être / peut être\nsur tout = surtout / sur tout\npar tout = partout / par tout\nen fin = enfin / en fin', choice: 'each' },
];

const t = (label: string, fn: () => unknown) => {
  let out: unknown;
  let best = Infinity;
  for (let i = 0; i < repeat; i++) {
    const t0 = performance.now();
    out = fn();
    best = Math.min(best, performance.now() - t0);
  }
  console.log(`${label.padEnd(52)} ${best.toFixed(0).padStart(7)} ms`);
  return out;
};

// texte : une ligne de FreEM = un paragraphe ; un titre par fichier
const blocks: Block[] = [];
for (const f of readdirSync(corpusDir).filter((x) => x.endsWith('.tsv')).sort()) {
  blocks.push({ role: 'head', level: 1, text: f.replace(/\.tsv$/, '') });
  for (const line of readFileSync(join(corpusDir, f), 'utf8').split('\n')) {
    const orig = line.split('\t')[0]?.trim();
    if (orig) blocks.push({ role: 'p', text: orig });
  }
}
const lexicon = t('lexique (' + lexPath + ')', () => new Lexicon((lexPath.endsWith('.gz') ? gunzipSync(readFileSync(lexPath)).toString('utf8') : readFileSync(lexPath, 'utf8')).split('\n'))) as Lexicon;
const doc = t('découpage du texte', () => buildDoc(blocks)) as ReturnType<typeof buildDoc>;
console.log(`  ${doc.blocks.length} blocs, ${doc.wordForm.length} mots, ${doc.forms.length} formes distinctes, lexique ${lexicon.size} formes`);

t('paires de mots à joindre (assistant)', () => findJoins(doc, lexicon, doc.forms));
const engine = t('moteur (compilation des règles)', () => new Engine(doc, RULES, lexicon)) as Engine;
t('nombre de candidats de chaque règle (' + RULES.length + ' règles)', () => engine.counts());
const pv = t('aperçu « ſ → s »', () => engine.candidates('r1')) as ReturnType<Engine['candidates']>;
console.log(`  ${pv.items.length} occurrences, ${pv.groups} groupes`);
t('application de « ſ → s » à tous les candidats', () => {
  const e2 = new Engine(doc, RULES, lexicon); // pour que --repeat mesure toujours la même chose
  return e2.applyCandidates(e2.candidates('r1'));
});
engine.applyCandidates(pv);
t('nombre de candidats après application', () => engine.counts());
for (const id of ['r2', 'uu', 'r3', 'r4']) engine.applyCandidates(engine.candidates(id));
t('aperçu des jonctions (après 5 règles)', () => [engine.candidates('j1'), engine.candidates('j2')]);
const lex = t('aperçu « accents par lexique » (après 5 règles)', () => engine.candidates('r6')) as ReturnType<Engine['candidates']>;
console.log(`  ${lex.items.length} occurrences, dont ${lex.items.filter((x) => x.each).length} à variantes`);
const mid = Math.floor(doc.wordForm.length / 2);
t('fiche d’un mot (propositions et parcours)', () => [engine.propositions(mid), engine.chain(mid)]);
const wp = t('mots qui ont une proposition (navigation)', () => engine.wordsWithPropositions()) as number[];
console.log(`  ${wp.length} mots`);
t('texte modernisé complet', () => doc.blocks.map((_, b) => engine.blockText(b)).join('\n').length);
t('bilan (mots modifiés)', () => engine.stats());
const state = t('enregistrement de l’état (JSON)', () => JSON.stringify(engine.exportState(docFingerprint(doc)))) as string;
console.log(`  ${(state.length / 1024 / 1024).toFixed(1)} Mo`);
t('reprise de l’état', () => new Engine(doc, RULES, lexicon).importState(JSON.parse(state), docFingerprint(doc)));
// mémoire gardée par le texte et le moteur (après ramasse-miettes si node est lancé avec --expose-gc)
const gc = (globalThis as { gc?: () => void }).gc;
if (gc) {
  gc();
  gc();
}
const mem = process.memoryUsage();
console.log(`mémoire : ${(mem.heapUsed / 1024 / 1024).toFixed(0)} Mo utilisés (tas${gc ? ', après ramasse-miettes' : ''}), ${(mem.rss / 1024 / 1024).toFixed(0)} Mo au total`);
void engine;
