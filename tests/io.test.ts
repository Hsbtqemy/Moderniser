import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { docFingerprint, Engine, type RuleDef } from '../src/engine';
import {
  applyProfileUpdate,
  applyRoles,
  docFromSource,
  exportDocx,
  exportOdt,
  exportPendingTsv,
  exportPlainText,
  exportReport,
  exportTei,
  exportTeiPair,
  revisionPreview,
  loadProject,
  parseTei,
  pendingRows,
  planProfileUpdate,
  readTextFile,
  readZip,
  runsText,
  saveProfile,
  saveProject,
  type SourceBlock,
  type TextMeta,
} from '../src/io';

const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL('./fixtures/io/' + name, import.meta.url))));

async function load(name: string) {
  const r = await readTextFile(name, bytes(name));
  const blocs = applyRoles(r.parsed);
  return { r, blocs, meta: r.meta };
}

const RULES: RuleDef[] = [
  { id: 's', prof: 'socle', kind: 'sub', from: 'ſ', to: 's' },
  { id: 'uv', prof: 'socle', kind: 'sub', from: 'u', to: 'v', before: 'v', after: 'v' },
  { id: 'l', prof: 'xvii', kind: 'list', list: 'eſtre = être\nmeſme = même\ntrõpent = trompent' },
];

/** Applique toutes les propositions de chaque règle, dans l'ordre. */
function applyAll(e: Engine) {
  for (const r of e.rules) e.applyCandidates(e.candidates(r.id));
}

async function descartes() {
  const { blocs, meta } = await load('descartes-pandoc.docx');
  const e = new Engine(docFromSource(blocs), RULES);
  applyAll(e);
  return { e, blocs, meta };
}

const allText = (e: Engine) => e.doc.blocks.map((_, i) => e.blockText(i).replace(/\uE000/g, '')).join('\n');

describe('import', () => {
  it('Word et OpenDocument (pandoc) donnent la même structure', async () => {
    const a = (await load('descartes-pandoc.docx')).blocs;
    const b = (await load('descartes-pandoc.odt')).blocs;
    const shape = (bs: SourceBlock[]) => bs.map((x) => [x.role, x.level ?? 0, x.n ?? 0, JSON.stringify(x.runs)]);
    expect(shape(a)).toEqual(shape(b));
    expect(a.map((x) => x.role)).toEqual(['head', 'head', 'p', 'note', 'quote', 'p']);
    expect(a[1].runs).toEqual([{ t: 'Pour bien conduire ſa raiſon, & chercher la verité dans les ſciences.', f: 'i' }]);
    expect(a[2].runs).toContainEqual({ call: 1 });
    expect(a[5].runs).toContainEqual({ t: 'r', f: 's' });
    expect(a[5].runs).toContainEqual({ t: 'vertus', f: 'b' });
  });

  it('Word fait à la main : styles, gras court, italique partiel, note', async () => {
    const { r, blocs } = await load('essai-main.docx');
    expect(blocs.map((b) => b.role)).toEqual(['head', 'p', 'p', 'note', 'quote', 'p']);
    expect(blocs[1].style).toContain('gras, court');
    expect(blocs[2].runs).toContainEqual({ t: 'Mo', f: 'i' });
    expect(r.report.warns.some((w) => w.includes('apostrophes'))).toBe(true);
  });

  it('TEI : têtes de niveau, note, vers', async () => {
    const { blocs } = await load('essai-tei.xml');
    expect(blocs.map((b) => b.role + (b.level ?? ''))).toEqual(['head1', 'head2', 'p', 'note', 'quote', 'l', 'l']);
  });

  it('texte brut : un bloc par paragraphe', async () => {
    const { blocs } = await load('essai.txt');
    expect(blocs.map((b) => runsText(b.runs))).toEqual(['Premier bloc suite du bloc.', 'Second bloc avec ſ.']);
  });

  it('un bloc ignoré emporte les notes qu’il est seul à appeler', async () => {
    const { r } = await load('essai-main.docx');
    const blocs = applyRoles(r.parsed, { Normal: 'ignore' });
    expect(blocs.some((b) => b.role === 'note')).toBe(false);
  });

  it('refuse un format inconnu', async () => {
    await expect(readTextFile('a.pdf', new Uint8Array())).rejects.toThrow(/non pris en charge/);
  });
});

describe('export TEI', () => {
  it('version modernisée relue par l’import : même texte, même structure', async () => {
    const { e, meta } = await descartes();
    const xml = exportTei(e, meta, { mode: 'reg' });
    const back = applyRoles(parseTei(xml));
    const e2 = new Engine(docFromSource(back));
    expect(allText(e2)).toBe(allText(e));
    expect(back.map((b) => b.role + (b.level ?? ''))).toEqual(['head1', 'head2', 'p', 'note', 'quote', 'p']);
    expect(back[1].runs.every((x) => !('t' in x) || x.f === 'i')).toBe(true);
  });

  it('version double : orig/reg, type et règle appliquée', async () => {
    const { e, meta } = await descartes();
    const xml = exportTei(e, meta);
    expect(xml).toContain('<choice><orig>eſtre</orig><reg type="regle" ana="#regle-s #regle-l">être</reg></choice>');
    expect(xml).toContain('<note place="foot" n="1">');
    expect(xml).toMatch(/<div type="niveau-1">\s*<head>/);
    expect(xml).toContain('<quote><p>');
  });

  it('deux fichiers : original intact et version modernisée', async () => {
    const { e, meta } = await descartes();
    const { orig, reg } = exportTeiPair(e, meta);
    expect(orig).toContain('eſtre');
    expect(orig).not.toContain('<choice>');
    expect(reg.slice(reg.indexOf('<text>'))).not.toContain('ſ');
  });

  it('une version seule : l’en-tête n’annonce pas d’autre fichier, l’original ne cite pas de règles', async () => {
    const { e, meta } = await descartes();
    const orig = exportTei(e, meta, { mode: 'orig' });
    expect(orig).toContain('eſtre');
    expect(orig).not.toContain('fichier séparé');
    expect(orig).not.toContain('<list>');
    const reg = exportTei(e, meta, { mode: 'reg' });
    expect(reg).not.toContain('fichier séparé');
    expect(reg).toContain('<item xml:id="regle-s">');
    expect(exportTeiPair(e, meta).orig).toContain('fichier séparé');
  });

  it('correction manuelle marquée comme telle', async () => {
    const { e, meta } = await descartes();
    const w = e.doc.forms.indexOf('vray');
    const word = e.doc.wordForm.indexOf(w);
    e.setManual(word, 'vrai');
    expect(exportTei(e, meta)).toContain('<reg type="manuel">vrai</reg>');
  });

  it('portée : seulement le paragraphe et sa note', async () => {
    const { e, meta } = await descartes();
    const xml = exportTei(e, meta, { scope: { from: 2, to: 2 }, mode: 'reg' });
    expect(xml).toContain('bon sens');
    expect(xml).toContain('Dioptrique');
    expect(xml).not.toContain('Ie pense');
  });
});

describe('export Word', () => {
  it('version modernisée relue par l’import : texte, styles, notes, mise en forme', async () => {
    const { e, meta } = await descartes();
    const docx = exportDocx(e, meta);
    const back = await readTextFile('x.docx', docx);
    const blocs = applyRoles(back.parsed);
    expect(blocs.map((b) => b.role + (b.level ?? ''))).toEqual(['head1', 'head2', 'p', 'note', 'quote', 'p']);
    expect(allText(new Engine(docFromSource(blocs)))).toBe(allText(e));
    expect(blocs[1].runs).toEqual([{ t: 'Pour bien conduire sa raison, & chercher la verité dans les sciences.', f: 'i' }]);
    expect(blocs[5].runs).toContainEqual({ t: 'r', f: 's' });
    expect(blocs[5].runs).toContainEqual({ t: 'vertus', f: 'b' });
    expect(blocs[2].runs).toContainEqual({ call: 1 });
  });

  it('version comparée : révisions Word, forme d’origine supprimée', async () => {
    const { e, meta } = await descartes();
    const docx = exportDocx(e, meta, { mode: 'compare', date: '2026-01-01T00:00:00Z' });
    const get = await readZip(docx);
    const xml = (await get('word/document.xml')) ?? '';
    expect(xml).toContain('<w:delText xml:space="preserve">eſtre</w:delText>');
    expect(xml).toMatch(/<w:ins w:id="\d+" w:author="Moderniser"[^>]*><w:r><w:t xml:space="preserve">être<\/w:t>/);
    // l'import lit la version acceptée
    const back = applyRoles((await readTextFile('x.docx', docx)).parsed);
    expect(allText(new Engine(docFromSource(back)))).toBe(allText(e));
  });

  it('transcription de l’original : texte d’origine', async () => {
    const { e, meta, blocs } = await descartes();
    const back = applyRoles((await readTextFile('x.docx', exportDocx(e, meta, { mode: 'orig' }))).parsed);
    expect(back.map((b) => runsText(b.runs))).toEqual(blocs.map((b) => runsText(b.runs)));
  });

  let pandoc = true;
  try {
    execFileSync('pandoc', ['--version']);
  } catch {
    pandoc = false;
  }
  it.skipIf(!pandoc)('le fichier s’ouvre dans pandoc avec titres, citation et note', async () => {
    const { e, meta } = await descartes();
    const dir = mkdtempSync(join(tmpdir(), 'mod-'));
    writeFileSync(join(dir, 'a.docx'), exportDocx(e, meta));
    const md = execFileSync('pandoc', ['-f', 'docx', '-t', 'markdown', join(dir, 'a.docx')], { encoding: 'utf8' });
    expect(md).toMatch(/^# DISCOVRS DE LA METHODE/m);
    expect(md).toMatch(/^## \*Pour bien conduire/m);
    expect(md).toContain('[^1]');
    expect(md).toMatch(/^> Ie pense, donc ie suis\./m);
    expect(md).toContain('M^r^');
  });
});

describe('export OpenDocument', () => {
  const read = async (odt: Uint8Array) => applyRoles((await readTextFile('x.odt', odt)).parsed);

  it('donne le même document que Word, modernisé et original', async () => {
    const { e, meta, blocs } = await descartes();
    for (const mode of ['reg', 'orig'] as const) {
      const word = applyRoles((await readTextFile('x.docx', exportDocx(e, meta, { mode }))).parsed);
      const odt = await read(exportOdt(e, meta, { mode }));
      expect(odt.map((b) => [b.role, b.level, b.runs])).toEqual(word.map((b) => [b.role, b.level, b.runs]));
      if (mode === 'orig') expect(odt.map((b) => runsText(b.runs))).toEqual(blocs.map((b) => runsText(b.runs)));
    }
  });

  it('version comparée : modifications suivies, relue comme acceptée', async () => {
    const { e, meta } = await descartes();
    const odt = exportOdt(e, meta, { mode: 'compare', date: '2026-01-01T00:00:00Z' });
    const xml = (await (await readZip(odt))('content.xml')) ?? '';
    expect(xml).toMatch(/<text:deletion>.*?<text:p text:style-name="Standard">eſtre<\/text:p><\/text:deletion>/);
    expect(xml).toMatch(/<text:change text:change-id="ct\d+"\/><text:change-start text:change-id="(ct\d+)"\/>être<text:change-end text:change-id="\1"\/>/);
    expect(allText(new Engine(docFromSource(await read(odt))))).toBe(allText(e));
  });

  it('le type du fichier vient en premier dans l’archive', async () => {
    const { e, meta } = await descartes();
    expect(new TextDecoder().decode(exportOdt(e, meta).slice(30, 77))).toBe('mimetypeapplication/vnd.oasis.opendocument.text');
  });
});

describe('autres exports', () => {
  it('mots en attente, rapport, texte brut', async () => {
    const { blocs, meta } = await load('descartes-pandoc.docx');
    const e = new Engine(docFromSource(blocs), RULES);
    e.applyCandidates(e.candidates('s'));
    const rows = pendingRows(e);
    expect(rows.length).toBeGreaterThan(0);
    const row = rows.find((r) => r.orig === 'auancer');
    expect(row?.proposals).toBe('avancer');
    expect(row?.context).toContain('[auancer]');
    const tsv = exportPendingTsv(rows).split('\n');
    expect(tsv[0].split('\t')).toHaveLength(7);
    expect(tsv).toHaveLength(rows.length + 1);

    const rep = exportReport(e, meta, { profileNames: new Map([['socle', 'Socle']]) });
    expect(rep).toContain('Socle');
    expect(rep).toMatch(/1\. .* appliquée à \d+ mot/);

    const txt = exportPlainText(e);
    expect(txt).toContain('LE bon sens');
    expect(txt).toContain('[1]');
    expect(txt).toMatch(/---\n\n1\. Voir la Dioptrique/);
  });

  it('texte brut de l’original, et aperçu des révisions', async () => {
    const { e } = await descartes();
    const orig = exportPlainText(e, 'all', 'orig');
    expect(orig).toContain('eſtre');
    expect(orig).toContain('[1]');
    const { parts, cut } = revisionPreview(e);
    expect(cut).toBe(false);
    expect(parts).toContainEqual({ orig: 'eſtre', fin: 'être' });
    const side = (k: 'orig' | 'fin') => parts.map((p) => ('fin' in p ? p[k] : p.text)).join('');
    expect(orig.startsWith(side('orig'))).toBe(true);
    expect(exportPlainText(e).startsWith(side('fin'))).toBe(true);
    expect(revisionPreview(e, 'all', 20).cut).toBe(true);
  });
});

describe('projet et profils', () => {
  it('le projet se recharge à l’identique', async () => {
    const { e, blocs, meta } = await descartes();
    e.setManual(5, 'Bon');
    const p = JSON.parse(JSON.stringify(saveProject(e, { meta, blocs }, [{ id: 'socle', nom: 'Socle' }], { relu: [2] })));
    const l = loadProject(p);
    expect(allText(l.engine)).toBe(allText(e));
    expect(l.engine.manual(5)?.text).toBe('Bon');
    expect(l.engine.journal.length).toBe(e.journal.length);
    expect(l.relecture).toEqual({ relu: [2] });
    expect(l.meta).toEqual(meta);
  });

  it('refuse un projet dont le texte a changé', async () => {
    const { e, blocs, meta } = await descartes();
    const p = saveProject(e, { meta, blocs }, []);
    const bad = structuredClone(p);
    bad.texte.blocs[0].runs = [{ t: 'Autre titre', f: '' }];
    expect(() => loadProject(bad)).toThrow(/autre texte/);
    expect(() => loadProject({ format: 'autre' })).toThrow(/pas un projet/);
  });

  it('mise à jour d’un profil : changements listés, mots traités conservés', async () => {
    const { e } = await descartes();
    const prof = saveProfile(e, { id: 'socle', nom: 'Socle', version: '1' });
    expect(prof.regles.map((r) => r.id)).toEqual(['s', 'uv']);

    const v2 = structuredClone(prof);
    v2.profil.version = '2';
    v2.regles[1] = { ...v2.regles[1], name: 'u entre voyelles' }; // description seule
    v2.regles[0] = { ...v2.regles[0], exc: ['eſt'] }; // effet
    v2.regles.splice(1, 0, { id: 'amp', prof: 'socle', kind: 'sub', from: '&', to: 'et', pos: 'word' });
    const before = allText(e);
    const plan = planProfileUpdate(e, v2);
    expect(plan.changes.map((c) => c.kind + ':' + c.id)).toEqual(['modifiee-effet:s', 'ajoutee:amp', 'modifiee-description:uv']);
    expect(plan.rules.map((r) => r.id)).toEqual(['s', 'amp', 'uv', 'l']);
    expect(plan.frozen.length).toBeGreaterThan(0);
    expect(plan.frozen.every((f) => f.kept === 'est' && f.would === 'eſt')).toBe(true);

    applyProfileUpdate(e, plan);
    expect(allText(e)).toBe(before);
    expect(e.manual(plan.frozen[0].w)?.kind).toBe('kept');
    expect(e.candidates('amp').items.length).toBe(1);
  });

  it('une règle retirée est signalée', async () => {
    const { e } = await descartes();
    const prof = saveProfile(e, { id: 'socle', nom: 'Socle' });
    prof.regles.pop();
    const plan = planProfileUpdate(e, prof);
    expect(plan.changes).toEqual([expect.objectContaining({ kind: 'retiree', id: 'uv' })]);
    expect(plan.rules.map((r) => r.id)).toEqual(['s', 'l']);
  });

  it('l’empreinte du texte ne dépend pas de la mise en forme', async () => {
    const a = docFromSource((await load('descartes-pandoc.docx')).blocs);
    const b = docFromSource((await load('descartes-pandoc.odt')).blocs);
    expect(docFingerprint(a)).toBe(docFingerprint(b));
  });
});

// garde le type pour les métadonnées utilisées plus haut
export type { TextMeta };
