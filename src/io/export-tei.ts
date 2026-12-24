/**
 * Export TEI.
 *
 * - Un fichier (référence) : chaque mot modernisé est noté
 *   <choice><orig>forme d'origine</orig><reg>forme modernisée</reg></choice>,
 *   avec le type de décision et les règles appliquées (ana="#regle-…").
 * - Deux fichiers séparés : la transcription de l'original d'un côté, la
 *   version modernisée de l'autre, sans <choice>.
 * - Une seule version, l'original ou la modernisée, sans <choice>.
 *
 * Les titres ouvrent des <div> imbriquées selon leur niveau ; les notes sont
 * placées à l'endroit de leur appel ; les vers consécutifs forment un <lg>.
 */

import type { Engine, Scope } from '../engine';
import { modParts, origParts, type Fmt, type Part } from './format';
import type { TextMeta } from './import';
import { blockLabels, blocksInScope, noteBlocks, pieces } from './walk';
import { xe, xmlId } from './xml';

export type TeiMode = 'both' | 'orig' | 'reg';

export interface TeiOptions {
  scope?: Scope;
  mode?: TeiMode;
  /** Nom des profils, pour la liste des règles (id → nom). */
  profileNames?: ReadonlyMap<string, string>;
  /** L'autre version est livrée à côté : l'en-tête le dit. */
  pair?: boolean;
}

const rendOf = (f: Fmt) => [f.includes('i') ? 'italic' : '', f.includes('b') ? 'bold' : '', f.includes('s') ? 'sup' : ''].filter(Boolean).join(' ');
const hi = (f: Fmt, s: string) => (f ? '<hi rend="' + rendOf(f) + '">' + s + '</hi>' : s);
const partsXml = (parts: Part[]) => parts.map((x) => hi(x.f, xe(x.text))).join('');

function inline(engine: Engine, b: number, mode: TeiMode, notes: Map<number, number>, inNote = false): string {
  let out = '';
  let gf = '';
  let buf = '';
  const flush = () => {
    if (buf) out += hi(gf, buf);
    buf = '';
  };
  for (const p of pieces(engine, b)) {
    let piece: string;
    let f: Fmt;
    if (p.kind === 'call') {
      if (inNote) continue;
      const nb = notes.get(p.n);
      piece = '<note place="foot" n="' + p.n + '">' + (nb === undefined ? '' : inline(engine, nb, mode, notes, true)) + '</note>';
      f = '';
    } else if (p.kind === 'sep') {
      piece = xe(p.text);
      f = p.f;
    } else {
      const f0 = p.fa[0] ?? '';
      const mixed = p.fa.some((x) => x !== f0);
      const changed = p.fin !== p.orig;
      const attr = p.manual
        ? ' type="' + (p.manual.kind === 'kept' ? 'conserve' : p.manual.kind === 'variant' ? 'variante' : 'manuel') + '"'
        : ' type="regle" ana="' + [...new Set([...engine.appliedRuleIds(p.w), ...(p.w2 === undefined ? [] : engine.appliedRuleIds(p.w2))])].map((id) => '#regle-' + xmlId(id)).join(' ') + '"';
      if (mixed) {
        f = '';
        const o = partsXml(origParts(p.orig, p.fa));
        const r = partsXml(modParts(p.orig, p.fin, p.fa));
        piece = mode === 'orig' || !changed ? o : mode === 'reg' ? r : '<choice><orig>' + o + '</orig><reg' + attr + '>' + r + '</reg></choice>';
      } else {
        f = f0;
        piece = mode === 'orig' || !changed ? xe(p.orig) : mode === 'reg' ? xe(p.fin) : '<choice><orig>' + xe(p.orig) + '</orig><reg' + attr + '>' + xe(p.fin) + '</reg></choice>';
      }
    }
    if (f !== gf) {
      flush();
      gf = f;
    }
    buf += piece;
  }
  flush();
  return out;
}

export function exportTei(engine: Engine, meta: TextMeta, opts: TeiOptions = {}): string {
  const mode = opts.mode ?? 'both';
  const doc = engine.doc;
  const scope = opts.scope ?? 'all';
  const inScope = blocksInScope(doc, scope);
  const notes = noteBlocks(doc);
  const labels = blockLabels(doc);
  // l'original livré seul ne doit rien aux règles
  const listRules = mode !== 'orig' || !!opts.pair;
  const rules = listRules ? engine.rules.filter((r) => !r.off) : [];
  const titleSuffix = mode === 'orig' ? ' — transcription de l’original' : mode === 'reg' ? ' — version modernisée' : '';
  const norm =
    mode === 'orig'
      ? 'Graphie de l’original, sans modernisation.' + (opts.pair ? ' La version modernisée est fournie dans un fichier séparé, produit avec les règles suivantes, dans l’ordre d’application :' : '')
      : mode === 'reg' && opts.pair
        ? 'Graphie modernisée mot à mot, chaque changement validé par l’expert. La transcription de l’original est fournie dans un fichier séparé. Règles, dans l’ordre d’application :'
        : 'Graphie modernisée mot à mot, chaque changement validé par l’expert. Règles, dans l’ordre d’application :';
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<TEI xmlns="http://www.tei-c.org/ns/1.0">',
    ' <teiHeader>',
    '  <fileDesc>',
    '   <titleStmt><title>' + xe(meta.title + titleSuffix) + '</title></titleStmt>',
    '   <publicationStmt><p>Export de travail de Moderniser</p></publicationStmt>',
    '   <sourceDesc><p>' + xe(meta.source ?? meta.title) + '</p></sourceDesc>',
    '  </fileDesc>',
    '  <encodingDesc>',
    '   <editorialDecl>',
    '    <normalization>',
    '     <p>' + norm + '</p>',
  ];
  if (listRules) out.push('     <list>');
  for (const r of rules) {
    const prof = r.def.prof ? opts.profileNames?.get(r.def.prof) ?? r.def.prof : '';
    out.push('      <item xml:id="regle-' + xmlId(r.id) + '">' + xe(r.label) + (prof ? ' (' + xe(prof) + ')' : '') + '</item>');
  }
  if (listRules) out.push('     </list>');
  out.push('    </normalization>', '   </editorialDecl>', '  </encodingDesc>', ' </teiHeader>', ' <text>', '  <body>');

  const open: number[] = []; // niveaux des <div> ouvertes
  const indent = () => '   ' + ' '.repeat(open.length);
  let inLg = false;
  const closeLg = () => {
    if (inLg) out.push(indent() + '</lg>');
    inLg = false;
  };
  doc.blocks.forEach((b, i) => {
    if (b.role === 'note' || !inScope.has(i)) return;
    const s = inline(engine, i, mode, notes);
    if (b.role !== 'l') closeLg();
    if (b.role === 'head') {
      const lv = b.level ?? 1;
      while (open.length && open[open.length - 1] >= lv) {
        open.pop();
        out.push(indent() + '</div>');
      }
      out.push(indent() + '<div type="niveau-' + lv + '">');
      open.push(lv);
      out.push(indent() + '<head>' + s + '</head>');
    } else if (b.role === 'quote') out.push(indent() + '<quote><p>' + s + '</p></quote>');
    else if (b.role === 'l') {
      if (!inLg) out.push(indent() + '<lg>');
      inLg = true;
      out.push(indent() + ' <l>' + s + '</l>');
    } else out.push(indent() + '<p n="' + labels[i].replace('§ ', '') + '">' + s + '</p>');
  });
  closeLg();
  while (open.length) {
    open.pop();
    out.push(indent() + '</div>');
  }
  out.push('  </body>', ' </text>', '</TEI>');
  return out.join('\n');
}

/** Deux fichiers séparés : l'original et la version modernisée. */
export function exportTeiPair(engine: Engine, meta: TextMeta, opts: Omit<TeiOptions, 'mode' | 'pair'> = {}): { orig: string; reg: string } {
  return { orig: exportTei(engine, meta, { ...opts, mode: 'orig', pair: true }), reg: exportTei(engine, meta, { ...opts, mode: 'reg', pair: true }) };
}
