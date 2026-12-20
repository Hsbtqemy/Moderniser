/**
 * Mise en forme du texte (gras, italique, exposant) et appels de note.
 *
 * À l'import, chaque bloc est une suite de passages (« runs ») : du texte avec
 * ses marques, ou un appel de note. Le moteur, lui, ne voit que le texte : les
 * marques sont gardées à part (FormatSpan) et reportées à l'export.
 */

import { NOTE_CALL, type Block, type FormatSpan, type Role } from '../engine';

/** Marques : b gras, i italique, s exposant, toujours dans cet ordre. */
export type Fmt = string;

export type Run = { t: string; f: Fmt } | { call: number };

/** Bloc tel qu'il sort de l'import, avant le découpage en mots. */
export interface SourceBlock {
  role: Role;
  level?: number;
  n?: number;
  style?: string;
  runs: Run[];
}

export const isCall = (r: Run): r is { call: number } => 'call' in r;

/** Réunit deux jeux de marques. */
export function addFmt(a: Fmt, b: Fmt): Fmt {
  return [...new Set((a + b).split(''))].filter(Boolean).sort().join('');
}

/** Réunit les passages voisins de même mise en forme et retire les passages vides. */
export function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const x of runs) {
    const l = out[out.length - 1];
    if (l && !isCall(l) && !isCall(x) && l.f === x.f) l.t += x.t;
    else out.push(isCall(x) ? { ...x } : { ...x });
  }
  return out.filter((x) => isCall(x) || x.t);
}

/** Retire les espaces de début et de fin de bloc. */
export function trimRuns(runs: Run[]): Run[] {
  const r = runs.map((x) => ({ ...x }));
  const blank = (x: Run) => !isCall(x) && !x.t.trim();
  while (r.length && blank(r[0])) r.shift();
  while (r.length && blank(r[r.length - 1])) r.pop();
  const first = r[0];
  if (first && !isCall(first)) first.t = first.t.replace(/^\s+/, '');
  const last = r[r.length - 1];
  if (last && !isCall(last)) last.t = last.t.replace(/\s+$/, '');
  return mergeRuns(r);
}

export const runsText = (runs: Run[]) => runs.map((r) => (isCall(r) ? '' : r.t)).join('');

/** Bloc du moteur : texte (appels de note marqués), passages mis en forme, numéros des notes appelées. */
export function toEngineBlock(b: SourceBlock): Block {
  let text = '';
  const spans: FormatSpan[] = [];
  const calls: number[] = [];
  for (const r of b.runs) {
    if (isCall(r)) {
      text += NOTE_CALL;
      calls.push(r.call);
      continue;
    }
    if (r.f) {
      const last = spans[spans.length - 1];
      if (last && last.to === text.length && last.f === r.f) last.to += r.t.length;
      else spans.push({ from: text.length, to: text.length + r.t.length, f: r.f });
    }
    text += r.t;
  }
  const out: Block = { role: b.role, text };
  if (b.level !== undefined) out.level = b.level;
  if (b.n !== undefined) out.n = b.n;
  if (b.style !== undefined) out.style = b.style;
  if (spans.length) out.spans = spans;
  if (calls.length) out.calls = calls;
  return out;
}

/** Inverse de toEngineBlock (pour l'enregistrement du projet). */
export function toSourceBlock(b: Block): SourceBlock {
  const runs: Run[] = [];
  let ci = 0;
  const spans = b.spans ?? [];
  let buf = '';
  let cur = '';
  let si = 0;
  const flush = () => {
    if (buf) runs.push({ t: buf, f: cur });
    buf = '';
  };
  for (let i = 0; i < b.text.length; i++) {
    const ch = b.text[i];
    if (ch === NOTE_CALL) {
      flush();
      runs.push({ call: b.calls?.[ci++] ?? 0 });
      continue;
    }
    while (si < spans.length && spans[si].to <= i) si++;
    const f = si < spans.length && spans[si].from <= i ? spans[si].f : '';
    if (f !== cur) {
      flush();
      cur = f;
    }
    buf += ch;
  }
  flush();
  const out: SourceBlock = { role: b.role, runs };
  if (b.level !== undefined) out.level = b.level;
  if (b.n !== undefined) out.n = b.n;
  if (b.style !== undefined) out.style = b.style;
  return out;
}

export interface Part {
  text: string;
  f: Fmt;
}

const mergeParts = (a: Part[]) =>
  a.reduce<Part[]>((o, x) => {
    const l = o[o.length - 1];
    if (l && l.f === x.f) l.text += x.text;
    else o.push({ ...x });
    return o;
  }, []);

/** Mot d'origine découpé selon sa mise en forme. */
export function origParts(orig: string, fa: Fmt[]): Part[] {
  return mergeParts(Array.from(orig).map((c, i) => ({ text: c, f: fa[i] ?? '' })));
}

/**
 * Mise en forme d'un mot modernisé. Si le mot d'origine n'a qu'une seule mise
 * en forme, le mot modernisé la reprend. Sinon, le début et la fin inchangés
 * gardent la leur, et la partie changée prend celle de l'endroit où elle commence
 * (« Mo|the » en partie en italique → « Mo|tte »).
 */
export function modParts(orig: string, fin: string, fa: Fmt[]): Part[] {
  const f0 = fa[0] ?? '';
  if (fa.every((x) => x === f0)) return [{ text: fin, f: f0 }];
  const o = orig;
  let i = 0;
  while (i < o.length && i < fin.length && o[i] === fin[i]) i++;
  let j = 0;
  while (j < o.length - i && j < fin.length - i && o[o.length - 1 - j] === fin[fin.length - 1 - j]) j++;
  const out: Part[] = [];
  for (let x = 0; x < i; x++) out.push({ text: fin[x], f: fa[x] ?? '' });
  const mid = fin.slice(i, fin.length - j);
  if (mid) out.push({ text: mid, f: fa[Math.min(i, o.length - 1)] ?? '' });
  for (let x = fin.length - j; x < fin.length; x++) out.push({ text: fin[x], f: fa[o.length - (fin.length - x)] ?? '' });
  return mergeParts(out);
}
