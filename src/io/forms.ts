/**
 * Fichier de la table des formes établies : un tableau séparé par des
 * tabulations, qui s'ouvre et se modifie dans un tableur.
 *
 *   Forme ancienne ⇥ Forme moderne (variantes séparées par « / ») ⇥ Textes (séparés par « ; »)
 *
 * À la lecture, « ancienne = moderne / variante » est accepté aussi, comme dans une règle de type liste.
 */

import { addForms, cleanForm, EMPTY_FORMS, isOldForm, sortedForms, type FormsTable } from '../engine';

const HEAD = ['Forme ancienne', 'Forme moderne', 'Textes'];

export function exportFormsTsv(table: FormsTable): string {
  const cell = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  const lines = sortedForms(table).map((e) => [e.old, e.forms.join(' / '), (e.src ?? []).map((s) => s.replace(/;/g, ',')).join(' ; ')].map(cell).join('\t'));
  return [HEAD.join('\t'), ...lines].join('\n') + '\n';
}

/** Une ligne « ancienne ⇥ moderne » ou « ancienne = moderne » ; null si elle ne se lit pas. */
export function parseFormLine(line: string): { old: string; forms: string[]; src?: string[] } | null {
  const tab = line.includes('\t');
  const i = line.indexOf('=');
  const cells = tab ? line.split('\t') : i >= 0 ? [line.slice(0, i), line.slice(i + 1)] : [];
  // un tableur met entre guillemets une cellule qui en contient
  const [old, mod, src] = cells.map((c) => c.trim().replace(/^"(.*)"$/, (_, x: string) => x.replace(/""/g, '"')).trim());
  const forms = (mod ?? '').split('/').map(cleanForm).filter((x): x is string => x !== null);
  if (!old || !isOldForm(old) || !forms.length) return null;
  const s = (src ?? '').split(';').map((x) => x.trim()).filter(Boolean);
  return s.length ? { old, forms, src: s } : { old, forms };
}

export function readForms(bytes: Uint8Array): { table: FormsTable; ignored: number } {
  // « Texte Unicode » d'Excel : UTF-16
  const enc = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(enc).decode(bytes);
  const items = [];
  let ignored = 0;
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim() || (i === 0 && line.startsWith(HEAD[0]))) continue;
    const e = parseFormLine(line);
    if (e) items.push(e);
    else ignored++;
  }
  if (!items.length) throw new Error('Aucune équivalence lue : une par ligne, forme ancienne puis forme moderne, séparées par une tabulation ou « = ».');
  return { table: addForms(EMPTY_FORMS, items), ignored };
}
