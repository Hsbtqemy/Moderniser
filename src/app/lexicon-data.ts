/**
 * Lexique fourni : formes de Grammalecte 7.7 (dictionnaire « classique »,
 * MPL 2.0), variantes classées par les fréquences de Lexique 3.83
 * (CC BY-SA 4.0). Fichier construit par scripts/lexique/build.py.
 */

export const BUNDLED_LEXICON = 'Grammalecte 7.7 « classique » (variantes classées par Lexique 3)';
export const BUNDLED_URL = 'lexique/fr-grammalecte.txt.gz';

/** Décompresse si le fichier est encore compressé (certains serveurs le décompressent eux-mêmes). */
export async function gunzipIfNeeded(bytes: Uint8Array): Promise<string> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }
  return new TextDecoder().decode(bytes);
}

/** Formes d'un fichier de lexique : une par ligne ; les lignes « # » sont des commentaires. */
export function lexiconLines(text: string): string[] {
  return text.split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
}

export async function fetchBundledLexicon(base = import.meta.env.BASE_URL): Promise<string[]> {
  const res = await fetch(base + BUNDLED_URL);
  if (!res.ok) throw new Error('lexique introuvable (' + res.status + ')');
  return lexiconLines(await gunzipIfNeeded(new Uint8Array(await res.arrayBuffer())));
}
