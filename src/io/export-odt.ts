/**
 * Export OpenDocument (.odt), pour LibreOffice et les autres traitements de
 * texte qui lisent ce format ouvert.
 *
 * Mêmes versions que l'export Word : modernisée, transcription de l'original,
 * ou comparée, où chaque mot changé est une modification suivie, à accepter ou
 * à refuser. Mêmes styles aussi : titres, citation, vers, notes de bas de page.
 */

import type { Engine } from '../engine';
import type { DocxOptions } from './export-docx';
import { modParts, origParts, type Fmt, type Part } from './format';
import type { TextMeta } from './import';
import { blocksInScope, noteBlocks, pieces } from './walk';
import { xe } from './xml';
import { writeZip } from './zip';

export const ODT_TYPE = 'application/vnd.oasis.opendocument.text';

const NS = [
  ['office', 'office'],
  ['style', 'style'],
  ['text', 'text'],
  ['fo', 'xsl-fo-compatible'],
  ['svg', 'svg-compatible'],
  ['meta', 'meta'],
]
  .map(([p, n]) => 'xmlns:' + p + '="urn:oasis:names:tc:opendocument:xmlns:' + n + ':1.0"')
  .concat('xmlns:dc="http://purl.org/dc/elements/1.1/"')
  .join(' ');
const DECL = '<?xml version="1.0" encoding="UTF-8"?>\n';

const FMTS: Fmt[] = ['b', 'i', 's', 'bi', 'bs', 'is', 'bis'];
const STYLE_OF: Record<string, string> = { p: 'Standard', quote: 'Quotations', l: 'Vers', note: 'Footnote' };

/** Texte XML ; plusieurs espaces de suite n'en feraient qu'une sans <text:s>. */
const txt = (s: string) => xe(s).replace(/ {2,}/g, (m) => ' <text:s text:c="' + (m.length - 1) + '"/>');
const run = (text: string, f: Fmt) => (!text ? '' : f ? '<text:span text:style-name="T_' + f + '">' + txt(text) + '</text:span>' : txt(text));
const runs = (parts: Part[]) => parts.map((q) => run(q.text, q.f)).join('');

function autoStyles(): string {
  return FMTS.map(
    (f) =>
      '<style:style style:name="T_' + f + '" style:family="text"><style:text-properties' +
      (f.includes('b') ? ' fo:font-weight="bold"' : '') +
      (f.includes('i') ? ' fo:font-style="italic"' : '') +
      (f.includes('s') ? ' style:text-position="super 58%"' : '') +
      '/></style:style>',
  ).join('');
}

function stylesXml(): string {
  const para = (name: string, display: string, pPr: string, tPr = '', attrs = '') =>
    '<style:style style:name="' + name + '" style:display-name="' + display + '" style:family="paragraph" style:parent-style-name="Standard"' + attrs + '>' +
    '<style:paragraph-properties ' + pPr + '/>' + (tPr ? '<style:text-properties ' + tPr + '/>' : '') + '</style:style>';
  return (
    DECL + '<office:document-styles ' + NS + ' office:version="1.3">' +
    '<office:font-face-decls><style:font-face style:name="Garamond" svg:font-family="Garamond"/></office:font-face-decls>' +
    '<office:styles>' +
    '<style:default-style style:family="paragraph"><style:text-properties style:font-name="Garamond" fo:font-size="12pt" fo:language="fr" fo:country="FR"/></style:default-style>' +
    '<style:style style:name="Standard" style:family="paragraph" style:class="text"><style:paragraph-properties fo:margin-bottom="0.212cm" fo:line-height="125%"/></style:style>' +
    para('Title', 'Title', 'fo:margin-bottom="0.423cm"', 'fo:font-size="20pt"') +
    [17, 15, 13]
      .map((size, i) =>
        para('Heading_20_' + (i + 1), 'Heading ' + (i + 1), 'fo:margin-top="0.423cm" fo:margin-bottom="0.212cm" fo:keep-with-next="always"', 'fo:font-size="' + size + 'pt" fo:font-weight="bold"', ' style:next-style-name="Standard" style:default-outline-level="' + (i + 1) + '"'),
      )
      .join('') +
    para('Quotations', 'Quotations', 'fo:margin-left="1cm" fo:margin-right="1cm"', 'fo:font-size="11pt"') +
    para('Vers', 'Vers', 'fo:margin-left="1cm" fo:margin-bottom="0cm"') +
    para('Footnote', 'Footnote', 'fo:margin-bottom="0cm"', 'fo:font-size="10pt"') +
    '<style:style style:name="Footnote_20_Symbol" style:display-name="Footnote Symbol" style:family="text"/>' +
    '<style:style style:name="Footnote_20_anchor" style:display-name="Footnote anchor" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style>' +
    '<text:notes-configuration text:note-class="footnote" text:citation-style-name="Footnote_20_Symbol" text:citation-body-style-name="Footnote_20_anchor" style:num-format="1" text:start-value="0" text:footnotes-position="page" text:start-numbering-at="document"/>' +
    '</office:styles>' +
    '<office:automatic-styles><style:page-layout style:name="page"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="2.5cm"/></style:page-layout></office:automatic-styles>' +
    '<office:master-styles><style:master-page style:name="Standard" style:page-layout-name="page"/></office:master-styles>' +
    '</office:document-styles>'
  );
}

export function exportOdt(engine: Engine, meta: TextMeta, opts: DocxOptions = {}): Uint8Array {
  const mode = opts.mode ?? 'reg';
  const date = opts.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const info = '<office:change-info><dc:creator>' + xe(opts.author ?? 'Moderniser') + '</dc:creator><dc:date>' + date + '</dc:date></office:change-info>';
  const doc = engine.doc;
  const inScope = blocksInScope(doc, opts.scope ?? 'all');
  const notes = noteBlocks(doc);
  // l'ordre des modifications est celui du texte ; leur contenu supprimé est rangé en tête du document
  const regions: string[] = [];
  const region = (inner: string) => {
    const id = 'ct' + (regions.length + 1);
    regions.push('<text:changed-region xml:id="' + id + '" text:id="' + id + '">' + inner + '</text:changed-region>');
    return id;
  };

  const content = (b: number, style: string, inNote: boolean): string => {
    let x = '';
    for (const p of pieces(engine, b)) {
      if (p.kind === 'call') {
        const nb = notes.get(p.n);
        if (inNote || nb === undefined || !inScope.has(nb)) continue;
        x +=
          '<text:note text:id="ftn' + p.n + '" text:note-class="footnote"><text:note-citation>' + p.n + '</text:note-citation><text:note-body>' +
          '<text:p text:style-name="Footnote">' + content(nb, 'Footnote', true) + '</text:p></text:note-body></text:note>';
        continue;
      }
      if (p.kind === 'sep') {
        x += run(p.text, p.f);
        continue;
      }
      if (mode === 'orig' || p.fin === p.orig) {
        x += runs(origParts(p.orig, p.fa));
        continue;
      }
      const fin = runs(modParts(p.orig, p.fin, p.fa));
      if (mode === 'reg') {
        x += fin;
        continue;
      }
      const del = region('<text:deletion>' + info + '<text:p text:style-name="' + style + '">' + runs(origParts(p.orig, p.fa)) + '</text:p></text:deletion>');
      const ins = region('<text:insertion>' + info + '</text:insertion>');
      x += '<text:change text:change-id="' + del + '"/><text:change-start text:change-id="' + ins + '"/>' + fin + '<text:change-end text:change-id="' + ins + '"/>';
    }
    return x;
  };

  const body: string[] = [];
  if (!doc.blocks.some((b) => b.role === 'head')) body.push('<text:p text:style-name="Title">' + txt(meta.title) + '</text:p>');
  doc.blocks.forEach((b, i) => {
    if (b.role === 'note' || !inScope.has(i)) return;
    if (b.role === 'head') {
      const lv = Math.min(3, b.level ?? 1);
      const style = 'Heading_20_' + lv;
      body.push('<text:h text:style-name="' + style + '" text:outline-level="' + lv + '">' + content(i, style, false) + '</text:h>');
    } else body.push('<text:p text:style-name="' + STYLE_OF[b.role] + '">' + content(i, STYLE_OF[b.role], false) + '</text:p>');
  });

  const tracked = regions.length ? '<text:tracked-changes text:track-changes="false">' + regions.join('') + '</text:tracked-changes>' : '';
  const entry = (path: string, type: string) => '<manifest:file-entry manifest:full-path="' + path + '" manifest:media-type="' + type + '"/>';
  return writeZip([
    // le format veut ce fichier en premier, sans compression
    { name: 'mimetype', data: ODT_TYPE },
    {
      name: 'META-INF/manifest.xml',
      data:
        DECL + '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">' +
        entry('/', ODT_TYPE) + entry('content.xml', 'text/xml') + entry('styles.xml', 'text/xml') + entry('meta.xml', 'text/xml') +
        '</manifest:manifest>',
    },
    {
      name: 'meta.xml',
      data:
        DECL + '<office:document-meta ' + NS + ' office:version="1.3"><office:meta><meta:generator>Moderniser</meta:generator><dc:title>' + xe(meta.title) +
        '</dc:title><dc:language>fr-FR</dc:language></office:meta></office:document-meta>',
    },
    { name: 'styles.xml', data: stylesXml() },
    {
      name: 'content.xml',
      data:
        DECL + '<office:document-content ' + NS + ' office:version="1.3"><office:automatic-styles>' + autoStyles() + '</office:automatic-styles><office:body><office:text>' +
        tracked + body.join('') + '</office:text></office:body></office:document-content>',
    },
  ]);
}
