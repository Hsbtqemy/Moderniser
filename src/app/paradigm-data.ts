/**
 * Formes modernes par genre et par nombre, pour préremplir une grille.
 * Tirées de Lexique 3.83 (CC BY-SA 4.0) par scripts/lexique/paradigmes.py ;
 * chargées seulement quand on remplit une grille.
 */

import { Paradigms } from '../engine';
import { gunzipIfNeeded, lexiconLines } from './lexicon-data';

export const PARADIGMS_URL = 'lexique/fr-paradigmes.txt.gz';

let loading: Promise<Paradigms> | null = null;

export function fetchParadigms(base = import.meta.env.BASE_URL): Promise<Paradigms> {
  loading ??= (async () => {
    const res = await fetch(base + PARADIGMS_URL);
    if (!res.ok) throw new Error('paradigmes introuvables (' + res.status + ')');
    return new Paradigms(lexiconLines(await gunzipIfNeeded(new Uint8Array(await res.arrayBuffer()))));
  })().catch((e) => {
    loading = null; // on pourra réessayer
    throw e;
  });
  return loading;
}
