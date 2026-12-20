/**
 * Export Word (.docx).
 *
 * - Version modernisée, ou transcription de l'original.
 * - Version comparée : chaque mot changé apparaît en révision Word (forme
 *   d'origine supprimée, forme modernisée insérée), que l'on peut relire,
 *   accepter ou refuser dans Word.
 *
 * Les titres prennent les styles intégrés « Titre 1 » à « Titre 3 », les
 * citations le style « Citation », les vers un style « Vers » ; les notes sont
 * de vraies notes de bas de page.
 */

import type { Engine, Scope } from '../engine';
import { modParts, origParts, type Fmt, type Part } from './format';
import type { TextMeta } from './import';
import { blocksInScope, noteBlocks, pieces } from './walk';
import { xe } from './xml';
import { writeZip } from './zip';

export type DocxMode = 'reg' | 'orig' | 'compare';

export interface DocxOptions {
  scope?: Scope;
  mode?: DocxMode;
  /** Auteur des révisions (version comparée). */
  author?: string;
  /** Date des révisions (ISO). Par défaut, maintenant. */
  date?: string;
}

const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const rPr = (f: Fmt, extra = '') => {
  const x = (f.includes('b') ? '<w:b/>' : '') + (f.includes('i') ? '<w:i/>' : '') + (f.includes('s') ? '<w:vertAlign w:val="superscript"/>' : '') + extra;
  return x ? '<w:rPr>' + x + '</w:rPr>' : '';
};
const run = (text: string, f: Fmt) => (text ? '<w:r>' + rPr(f) + '<w:t xml:space="preserve">' + xe(text) + '</w:t></w:r>' : '');
const delRun = (text: string, f: Fmt) => (text ? '<w:r>' + rPr(f) + '<w:delText xml:space="preserve">' + xe(text) + '</w:delText></w:r>' : '');
const noteRef = (n: number) => '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="' + n + '"/></w:r>';

const STYLE_OF: Record<string, string> = { p: 'Normal', quote: 'Quote', l: 'Vers', note: 'FootnoteText' };

function stylesXml(): string {
  const para = (id: string, name: string, body: string, extra = '') =>
    '<w:style w:type="paragraph" w:styleId="' + id + '"' + extra + '><w:name w:val="' + name + '"/>' + body + '</w:style>';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ' +
    W_NS +
    '>' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Garamond" w:hAnsi="Garamond" w:cs="Garamond"/><w:sz w:val="24"/><w:lang w:val="fr-FR"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    para('Normal', 'Normal', '<w:qFormat/>', ' w:default="1"') +
    para('Title', 'Title', '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:sz w:val="40"/></w:rPr>') +
    [1, 2, 3]
      .map((n) =>
        para(
          'Heading' + n,
          'heading ' + n,
          '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="' +
            (n - 1) +
            '"/></w:pPr><w:rPr><w:b/><w:sz w:val="' +
            [34, 30, 26][n - 1] +
            '"/></w:rPr>',
        ),
      )
      .join('') +
    para('Quote', 'Quote', '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="567" w:right="567"/></w:pPr><w:rPr><w:sz w:val="22"/></w:rPr>') +
    para('Vers', 'Vers', '<w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="0"/><w:ind w:left="567"/></w:pPr>') +
    para('FootnoteText', 'footnote text', '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr>') +
    '<w:style w:type="character" w:styleId="FootnoteReference"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>' +
    '</w:styles>'
  );
}

export function exportDocx(engine: Engine, meta: TextMeta, opts: DocxOptions = {}): Uint8Array {
  const mode = opts.mode ?? 'reg';
  const author = xe(opts.author ?? 'Moderniser');
  const date = opts.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const doc = engine.doc;
  const inScope = blocksInScope(doc, opts.scope ?? 'all');
  const notes = noteBlocks(doc);
  let revId = 1;

  const content = (b: number, inNote: boolean): string => {
    let x = '';
    for (const p of pieces(engine, b)) {
      if (p.kind === 'call') {
        if (!inNote && inScope.has(notes.get(p.n) ?? -1)) x += noteRef(p.n);
        continue;
      }
      if (p.kind === 'sep') {
        x += run(p.text, p.f);
        continue;
      }
      const changed = p.fin !== p.orig;
      const op: Part[] = origParts(p.orig, p.fa);
      if (mode === 'orig' || !changed) {
        x += op.map((q) => run(q.text, q.f)).join('');
        continue;
      }
      const mp = modParts(p.orig, p.fin, p.fa);
      if (mode === 'reg') {
        x += mp.map((q) => run(q.text, q.f)).join('');
        continue;
      }
      const attrs = ' w:author="' + author + '" w:date="' + date + '"';
      x += '<w:del w:id="' + revId++ + '"' + attrs + '>' + op.map((q) => delRun(q.text, q.f)).join('') + '</w:del>';
      x += '<w:ins w:id="' + revId++ + '"' + attrs + '>' + mp.map((q) => run(q.text, q.f)).join('') + '</w:ins>';
    }
    return x;
  };

  const body: string[] = [];
  if (!doc.blocks.some((b) => b.role === 'head')) {
    body.push('<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>' + run(meta.title, '') + '</w:p>');
  }
  doc.blocks.forEach((b, i) => {
    if (b.role === 'note' || !inScope.has(i)) return;
    const style = b.role === 'head' ? 'Heading' + Math.min(3, b.level ?? 1) : STYLE_OF[b.role];
    const pPr = style === 'Normal' ? '' : '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>';
    body.push('<w:p>' + pPr + content(i, false) + '</w:p>');
  });

  const footnotes: string[] = [
    '<w:footnote w:type="separator" w:id="-1"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:separator/></w:r></w:p></w:footnote>',
    '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>',
  ];
  for (const [n, nb] of notes) {
    if (!inScope.has(nb)) continue;
    footnotes.push(
      '<w:footnote w:id="' +
        n +
        '"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteRef/></w:r>' +
        run(' ', '') +
        content(nb, true) +
        '</w:p></w:footnote>',
    );
  }

  const decl = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const files = [
    {
      name: '[Content_Types].xml',
      data:
        decl +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
        '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      data:
        decl +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'docProps/core.xml',
      data:
        decl +
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        '<dc:title>' +
        xe(meta.title) +
        '</dc:title><dc:creator>Moderniser</dc:creator><dc:language>fr-FR</dc:language>' +
        '</cp:coreProperties>',
    },
    {
      name: 'word/_rels/document.xml.rels',
      data:
        decl +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'word/settings.xml',
      data: decl + '<w:settings ' + W_NS + '><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr></w:settings>',
    },
    { name: 'word/styles.xml', data: stylesXml() },
    { name: 'word/footnotes.xml', data: decl + '<w:footnotes ' + W_NS + '>' + footnotes.join('') + '</w:footnotes>' },
    {
      name: 'word/document.xml',
      data:
        decl +
        '<w:document ' +
        W_NS +
        '><w:body>' +
        body.join('') +
        '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
        '</w:body></w:document>',
    },
  ];
  return writeZip(files);
}
