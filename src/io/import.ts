/**
 * Import d'un texte : Word (.docx), OpenDocument (.odt), TEI (.xml), texte brut (.txt).
 *
 * L'import garde la structure du texte : les styles de paragraphe (titres,
 * citations, vers), le gras, l'italique, les exposants, les notes de bas de
 * page (rattachées à leur appel). Il dit aussi ce qu'il ne reprend pas
 * (soulignements, petites capitales, tableaux, images) et signale les
 * caractères rares, pour que l'expert sache quelles règles prévoir.
 *
 * Chaque style du document reçoit un rôle (titre 1 à 3, paragraphe, citation,
 * vers, ou ignoré), deviné d'après son nom ; l'expert peut le changer avant
 * d'ouvrir le texte (applyRoles).
 */

import { buildDoc, type Doc, type Role } from '../engine';
import { readZip } from './zip';
import { addFmt, isCall, mergeRuns, runsText, toEngineBlock, trimRuns, type Fmt, type Run, type SourceBlock } from './format';
import { unent } from './xml';

/** Passage brut : l'appel de note porte encore l'identifiant du fichier. */
type RawRun = { t: string; f: Fmt } | { callId: string };

interface RawBlock {
  style: string;
  runs: RawRun[];
}

/** Bloc lu, avant le choix des rôles : le style d'origine, ou une note. */
export interface ParsedBlock {
  style: string;
  /** 'note' pour une note de bas de page ; sinon le rôle se décide d'après le style. */
  note?: number;
  runs: Run[];
}

export interface Parsed {
  blocks: ParsedBlock[];
  /** Styles rencontrés : nombre de blocs, premier exemple. */
  styles: Map<string, { n: number; sample: string }>;
  notes: number;
  italic: number;
  sup: number;
  /** Mises en forme non reprises. */
  lost: Array<{ label: string; n: number }>;
  plain: boolean;
}

export type RoleChoice = 'h1' | 'h2' | 'h3' | 'p' | 'quote' | 'l' | 'ignore';

export const ROLE_NAMES: Record<RoleChoice | 'note', string> = {
  h1: 'Titre 1',
  h2: 'Titre 2',
  h3: 'Titre 3',
  p: 'Paragraphe',
  quote: 'Citation',
  l: 'Vers',
  note: 'Note',
  ignore: 'Ignorer',
};

/** Marque ajoutée au style des paragraphes courts entièrement en gras : peut-être des titres faits à la main. */
export const BOLD_SHORT = ' · gras, court';

const strip = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Rôle deviné d'après le nom du style. */
export function guessRole(name: string): RoleChoice {
  const n = strip(String(name).toLowerCase());
  if (n.includes(BOLD_SHORT.trim())) return 'p';
  const m = n.match(/(?:titre|heading|title|head)\D*([1-6])/);
  if (m) return ('h' + Math.min(3, +m[1])) as RoleChoice;
  if (/sous-?titre|subtitle/.test(n)) return 'h2';
  if (/^titre|^title|^heading/.test(n)) return 'h1';
  if (/citation|quot|block ?text/.test(n)) return 'quote';
  if (/^vers|verse|poem|poeme|^<l>/.test(n)) return 'l';
  return 'p';
}

/** Lit les passages d'un fragment XML, en suivant l'imbrication des balises de mise en forme. */
function inlineRuns(inner: string, fmtOf: (tag: string, attrs: string) => Fmt): RawRun[] {
  const runs: RawRun[] = [];
  const stack: Fmt[] = [''];
  inner.replace(/<(\/?)([\w:.-]+)([^>]*?)(\/?)>|([^<]+)/g, (m, cl: string, tag: string, attrs: string, self: string, text: string) => {
    const cur = stack[stack.length - 1];
    if (text !== undefined) {
      const t = unent(text.replace(/\s+/g, ' '));
      if (t) runs.push({ t, f: cur });
      return m;
    }
    if (tag === 'call') {
      runs.push({ callId: (attrs.match(/n="([^"]+)"/) || [])[1] ?? '' });
      return m;
    }
    if (self) {
      if (/^(text:s|text:tab|text:line-break|lb)$/.test(tag)) runs.push({ t: ' ', f: cur });
      return m;
    }
    if (cl) {
      if (stack.length > 1) stack.pop();
      return m;
    }
    stack.push(addFmt(cur, fmtOf(tag, attrs) || ''));
    return m;
  });
  return runs;
}

const WORDS = /[\p{L}\p{M}&⁊]+/gu;

/** Assemble : numérote les notes dans l'ordre des appels et les place juste après leur bloc. */
function finish(blocks: RawBlock[], notes: Map<string, RawRun[]>, extra: { lost?: Parsed['lost']; plain?: boolean }): Parsed {
  const out: ParsedBlock[] = [];
  const styles = new Map<string, { n: number; sample: string }>();
  const num = new Map<string, number>();
  const idOf = new Map<number, string>();
  let n = 0;
  let italic = 0;
  let sup = 0;
  const toRuns = (raw: RawRun[], inNote: boolean): Run[] => {
    const runs: Run[] = [];
    for (const r of raw) {
      if ('callId' in r) {
        if (inNote) continue; // pas de note dans une note
        let k = num.get(r.callId);
        if (k === undefined) {
          num.set(r.callId, (k = ++n));
          idOf.set(k, r.callId);
        }
        runs.push({ call: k });
      } else runs.push({ t: r.t, f: r.f });
    }
    return trimRuns(runs);
  };
  for (const b of blocks) {
    const runs = toRuns(b.runs, false);
    if (!runs.length) continue;
    const txt = runsText(runs).trim();
    const words = (txt.match(WORDS) || []).length;
    const textRuns = runs.filter((r) => !isCall(r) && r.t.trim()) as Array<{ t: string; f: Fmt }>;
    let style = b.style;
    if (guessRole(style) === 'p' && words && words <= 15 && textRuns.length && textRuns.every((r) => r.f.includes('b'))) style += BOLD_SHORT;
    const st = styles.get(style) ?? { n: 0, sample: txt.slice(0, 48) + (txt.length > 48 ? '…' : '') };
    st.n++;
    styles.set(style, st);
    for (const r of runs) {
      if (isCall(r)) continue;
      if (r.f.includes('i')) italic++;
      if (r.f.includes('s')) sup++;
    }
    out.push({ style, runs });
    for (const r of runs) {
      if (!isCall(r)) continue;
      const id = idOf.get(r.call);
      const nb = id !== undefined ? notes.get(id) : undefined;
      if (!nb) continue;
      const nr = toRuns(nb, true);
      for (const x of nr) if (!isCall(x) && x.f.includes('i')) italic++;
      out.push({ style: 'Note', note: r.call, runs: nr });
    }
  }
  return { blocks: out, styles, notes: n, italic, sup, lost: extra.lost ?? [], plain: !!extra.plain };
}

// ---------------------------------------------------------------- Word

/** Lit document.xml, footnotes.xml et styles.xml d'un .docx. */
export function parseDocx(xml: string, footnotes?: string | null, stylesXml?: string | null): Parsed {
  const names = new Map<string, string>();
  (stylesXml || '').replace(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>[\s\S]*?<w:name w:val="([^"]+)"/g, (m, id: string, nm: string) => {
    names.set(id, nm);
    return m;
  });
  const runsOf = (px: string): RawRun[] => {
    const runs: RawRun[] = [];
    for (const r of px.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || []) {
      const fr = r.match(/<w:footnoteReference\b[^>]*w:id="(\d+)"/);
      if (fr) {
        runs.push({ callId: fr[1] });
        continue;
      }
      const pr = (r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/) || [''])[0];
      const on = (tag: string) => new RegExp('<w:' + tag + '(?:\\s+w:val="(?:1|true|on)")?\\s*\\/>').test(pr);
      const f = addFmt((on('i') ? 'i' : '') + (on('b') ? 'b' : ''), /<w:vertAlign\s+w:val="superscript"\s*\/>/.test(pr) ? 's' : '');
      let t = '';
      r.replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/>|<w:noBreakHyphen\s*\/>/g, (m, x: string | undefined) => {
        t += x !== undefined ? unent(x) : m.includes('Hyphen') ? '-' : ' ';
        return m;
      });
      if (t) runs.push({ t, f });
    }
    return runs;
  };
  const notes = new Map<string, RawRun[]>();
  (footnotes || '').replace(/<w:footnote\b(?![^>]*w:type=)[^>]*w:id="(\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g, (m, id: string, inner: string) => {
    const paras = inner.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
    notes.set(id, paras.flatMap((px, i) => (i ? [{ t: ' ', f: '' } as RawRun] : []).concat(runsOf(px))));
    return m;
  });
  const blocks: RawBlock[] = (xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []).map((px) => {
    const id = (px.match(/<w:pStyle w:val="([^"]+)"/) || [])[1];
    return { style: id ? (names.get(id) ?? id) : 'Normal', runs: runsOf(px) };
  });
  const cnt = (re: RegExp) => (xml.match(re) || []).length;
  const lost: Parsed['lost'] = [];
  const u = cnt(/<w:u w:val="(?!none)/g);
  const sc = cnt(/<w:smallCaps(?:\s+w:val="(?:1|true|on)")?\s*\/>/g);
  const tb = cnt(/<w:tbl>/g);
  const img = cnt(/<w:drawing>/g);
  if (u) lost.push({ label: 'Soulignements', n: u });
  if (sc) lost.push({ label: 'Petites capitales', n: sc });
  if (tb) lost.push({ label: 'Tableaux', n: tb });
  if (img) lost.push({ label: 'Images', n: img });
  return finish(blocks, notes, { lost });
}

// ---------------------------------------------------------------- OpenDocument

const odtName = (s: string) => s.replace(/_20_/g, ' ').replace(/_5f_/g, '_');

/** Lit content.xml d'un .odt. */
export function parseOdt(xml: string): Parsed {
  // modifications suivies : on lit la version acceptée, sans les passages supprimés, rangés à part
  xml = xml.replace(/<text:tracked-changes\b[\s\S]*?<\/text:tracked-changes>/g, '');
  const tmap = new Map<string, Fmt>();
  const pmap = new Map<string, { parent?: string; f: Fmt }>();
  xml.replace(/<style:style\b([^>]*)>([\s\S]*?)<\/style:style>/g, (m, a: string, inner: string) => {
    const name = (a.match(/style:name="([^"]+)"/) || [])[1] ?? '';
    const fam = (a.match(/style:family="([^"]+)"/) || [])[1];
    const parent = (a.match(/style:parent-style-name="([^"]+)"/) || [])[1];
    const tp = (inner.match(/<style:text-properties\b[^>]*>/) || [''])[0];
    const f = addFmt((/fo:font-style="italic"/.test(tp) ? 'i' : '') + (/fo:font-weight="bold"/.test(tp) ? 'b' : ''), /style:text-position="super/.test(tp) ? 's' : '');
    if (fam === 'text') tmap.set(name, f);
    if (fam === 'paragraph') pmap.set(name, { parent, f });
    return m;
  });
  const fmtOf = (tag: string, attrs: string) => (tag === 'text:span' ? (tmap.get((attrs.match(/text:style-name="([^"]+)"/) || [])[1] ?? '') ?? '') : '');
  const notes = new Map<string, RawRun[]>();
  let k = 0;
  const body = xml.replace(/<text:note[ >][\s\S]*?<text:note-body>([\s\S]*?)<\/text:note-body>[\s\S]*?<\/text:note>/g, (m, nb: string) => {
    const id = 'n' + ++k;
    const paras = nb.match(/<text:p\b[^>]*>[\s\S]*?<\/text:p>/g) || [];
    notes.set(id, paras.flatMap((px, i) => (i ? [{ t: ' ', f: '' } as RawRun] : []).concat(inlineRuns(px.replace(/^<text:p\b[^>]*>|<\/text:p>$/g, ''), fmtOf))));
    return '<call n="' + id + '"/>';
  });
  const blocks: RawBlock[] = [];
  body.replace(/<text:(p|h)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/text:\1>)/g, (m, tag: string, attrs: string, inner: string | undefined) => {
    if (!inner) return m;
    const sn = (attrs.match(/text:style-name="([^"]+)"/) || [])[1] || '';
    const lvl = (attrs.match(/text:outline-level="(\d)"/) || [])[1];
    const ps = pmap.get(sn);
    const base = ps ? ps.parent || sn : sn;
    const pf = ps ? ps.f : '';
    const style = base ? odtName(base) : tag === 'h' ? 'Titre ' + (lvl || 1) : 'Standard';
    const runs = inlineRuns(inner, fmtOf).map((r) => ('t' in r && pf ? { ...r, f: addFmt(r.f, pf) } : r));
    blocks.push({ style: tag === 'h' && !/\d/.test(style) ? style + ' ' + (lvl || 1) : style, runs });
    return m;
  });
  return finish(blocks, notes, {});
}

// ---------------------------------------------------------------- TEI

/** Lit un fichier TEI. Dans <choice>, seule la forme d'origine (orig, sic, abbr) est gardée. */
export function parseTei(xml: string): Parsed {
  const fmtOf = (tag: string, attrs: string) => {
    if (tag === 'emph') return 'i';
    if (tag !== 'hi') return '';
    const r = (attrs.match(/rend="([^"]+)"/) || [])[1] || 'italic';
    return addFmt((/ital/.test(r) ? 'i' : '') + (/bold/.test(r) ? 'b' : ''), /sup/.test(r) ? 's' : '');
  };
  let b = (xml.match(/<body\b[\s\S]*<\/body>/) || [xml])[0].replace(/<(reg|corr|expan)\b[\s\S]*?<\/\1>/g, '');
  const notes = new Map<string, RawRun[]>();
  let k = 0;
  b = b.replace(/<note\b[^>]*>([\s\S]*?)<\/note>/g, (m, nb: string) => {
    const id = 'n' + ++k;
    notes.set(id, inlineRuns(nb.replace(/<\/?p\b[^>]*>/g, ' '), fmtOf));
    return '<call n="' + id + '"/>';
  });
  const blocks: RawBlock[] = [];
  b.replace(/<(head|p|l)\b([^>]*)>([\s\S]*?)<\/\1>/g, (m, tag: string, _attrs: string, inner: string, idx: number) => {
    const before = b.slice(0, idx);
    const depth = Math.max(1, (before.match(/<div\b/g) || []).length - (before.match(/<\/div>/g) || []).length);
    const inQuote = before.lastIndexOf('<quote') > before.lastIndexOf('</quote');
    const style = tag === 'head' ? '<head> niveau ' + Math.min(3, depth) : tag === 'l' ? '<l>' : inQuote ? '<quote>' : '<p>';
    blocks.push({ style, runs: inlineRuns(inner, fmtOf) });
    return m;
  });
  return finish(blocks, notes, {});
}

// ---------------------------------------------------------------- texte brut

/** Texte brut : un bloc par paragraphe (séparés par une ligne vide), ou par ligne s'il n'y a pas de ligne vide. */
export function parseTxt(s: string): Parsed {
  let parts = s
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (parts.length === 1 && s.split('\n').filter((x) => x.trim()).length > 1)
    parts = s
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
  return finish(
    parts.map((t) => ({ style: 'Texte brut', runs: [{ t, f: '' }] })),
    new Map(),
    { plain: true },
  );
}

// ---------------------------------------------------------------- contrôle à l'entrée

const CHAR_NAMES: Record<string, string> = {
  'ſ': 's long',
  '&': 'esperluette',
  'õ': 'o tilde',
  'ã': 'a tilde',
  'ẽ': 'e tilde',
  'ũ': 'u tilde',
  'ĩ': 'i tilde',
  'ñ': 'n tilde',
  'ꝑ': 'p barré (per)',
  'ꝓ': 'p barré (pro)',
  'ꝗ': 'q barré (quod)',
  'ꝯ': 'abréviation con',
  'ꝰ': 'abréviation us',
  '\u0303': 'tilde combinant',
  '\u0304': 'macron combinant',
  'ƒ': 'f crosse',
  'ȝ': 'yogh',
  'ꝛ': 'r rotunda',
  'ð': 'eth',
  'þ': 'thorn',
};
const COMMON = /[a-zA-Z0-9àâäéèêëîïôöûùüçœæÿÀÂÄÉÈÊËÎÏÔÖÛÙÜÇŒÆŸ]/;

export interface ImportReport {
  rows: Array<{ k: string; v: string }>;
  /** Caractères hors de l'alphabet moderne, du plus fréquent au moins fréquent. */
  chars: Array<{ c: string; name: string; n: number }>;
  warns: string[];
  words: number;
  /** Styles du document et rôle deviné. */
  styles: Array<{ name: string; n: number; sample: string; guess: RoleChoice }>;
}

export function checkText(parsed: Parsed, fileName: string, format: string): ImportReport {
  const all = parsed.blocks.map((b) => runsText(b.runs)).join('\n');
  const counts = new Map<string, number>();
  for (const ch of all.normalize('NFC')) if (/[\p{L}\p{M}&⁊]/u.test(ch) && !COMMON.test(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  const chars = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([c, n]) => ({
      c: /\p{M}/u.test(c) ? '◌' + c : c,
      name: CHAR_NAMES[c] ?? 'caractère rare (U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0') + ')',
      n,
    }));
  const words = (all.match(WORDS) || []).length;
  const nText = parsed.blocks.filter((b) => b.note === undefined).length;
  const rows = [
    { k: 'Fichier', v: fileName + ' · ' + format },
    { k: 'Blocs de texte', v: String(nText) },
    { k: 'Mots', v: String(words) },
    { k: 'Notes', v: parsed.notes ? parsed.notes + ', rattachées à leur appel' : '0' },
    { k: 'Italique', v: parsed.italic + (parsed.italic > 1 ? ' passages' : ' passage') },
    { k: 'Exposants', v: String(parsed.sup) },
  ];
  const warns: string[] = [];
  const ap1 = (all.match(/'/g) || []).length;
  const ap2 = (all.match(/’/g) || []).length;
  if (ap1 && ap2) warns.push('Deux sortes d’apostrophes : ' + ap2 + ' courbe(s) ’ et ' + ap1 + ' droite(s) \'. À harmoniser dans la source, ou par une règle de ponctuation.');
  if (!nText) warns.push('Aucun texte reconnu : vérifiez le fichier.');
  if (parsed.plain) warns.push('Texte brut : aucune structure à récupérer, chaque bloc devient un paragraphe.');
  if ([...parsed.styles.keys()].some((s) => s.endsWith(BOLD_SHORT)))
    warns.push('Des paragraphes courts entièrement en gras, sans style de titre : ce sont peut-être des titres mis en forme à la main. Choisissez leur rôle.');
  for (const l of parsed.lost) warns.push(l.label + ' (' + l.n + ') : non repris.');
  const styles = [...parsed.styles.entries()].map(([name, s]) => ({ name, n: s.n, sample: s.sample, guess: guessRole(name) }));
  return { rows, chars, warns, words, styles };
}

/** Applique les rôles choisis pour chaque style (à défaut, le rôle deviné). */
export function applyRoles(parsed: Parsed, roles: Record<string, RoleChoice> = {}): SourceBlock[] {
  const out: SourceBlock[] = [];
  for (const b of parsed.blocks) {
    if (b.note !== undefined) {
      out.push({ role: 'note', n: b.note, style: b.style, runs: b.runs });
      continue;
    }
    const r = roles[b.style] ?? guessRole(b.style);
    if (r === 'ignore') continue;
    if (r[0] === 'h') out.push({ role: 'head', level: +r[1], style: b.style, runs: b.runs });
    else out.push({ role: r as Role, style: b.style, runs: b.runs });
  }
  // une note dont l'appel est dans un bloc ignoré n'a plus de raison d'être
  const called = new Set(out.flatMap((b) => (b.role === 'note' ? [] : b.runs.filter(isCall).map((r) => r.call))));
  return out.filter((b) => b.role !== 'note' || called.has(b.n!)).map((b) => ({ ...b, runs: mergeRuns(b.runs) }));
}

/** Document du moteur à partir des blocs importés. */
export function docFromSource(blocks: SourceBlock[]): Doc {
  return buildDoc(blocks.map(toEngineBlock));
}

export interface TextMeta {
  /** Titre du texte (par défaut, le nom du fichier). */
  title: string;
  /** D'où vient le texte. */
  source?: string;
  /** Nom de base des fichiers exportés. */
  file: string;
}

export interface ImportResult {
  name: string;
  format: string;
  parsed: Parsed;
  report: ImportReport;
  meta: TextMeta;
}

export const slug = (s: string) =>
  strip(String(s).toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'texte';

const dec = new TextDecoder();

/** Lit un fichier de texte d'après son extension. */
export async function readTextFile(name: string, bytes: Uint8Array): Promise<ImportResult> {
  const ext = (name.split('.').pop() || '').toLowerCase();
  let parsed: Parsed;
  let format: string;
  if (ext === 'docx') {
    const get = await readZip(bytes);
    const xml = await get('word/document.xml');
    if (!xml) throw new Error('Document Word sans contenu lisible.');
    parsed = parseDocx(xml, await get('word/footnotes.xml'), await get('word/styles.xml'));
    format = 'Word';
  } else if (ext === 'odt') {
    const get = await readZip(bytes);
    const xml = await get('content.xml');
    if (!xml) throw new Error('Document OpenDocument sans contenu lisible.');
    parsed = parseOdt(xml);
    format = 'OpenDocument';
  } else if (ext === 'xml') {
    parsed = parseTei(dec.decode(bytes));
    format = 'TEI';
  } else if (ext === 'txt') {
    parsed = parseTxt(dec.decode(bytes));
    format = 'texte brut';
  } else throw new Error('Format non pris en charge : .' + ext + '. Formats acceptés : .docx, .odt, .txt, .xml (TEI).');
  const base = name.replace(/\.[^.]+$/, '');
  return { name, format, parsed, report: checkText(parsed, name, format), meta: { title: base, source: 'importé depuis ' + format + ' (' + name + ')', file: slug(base) } };
}
