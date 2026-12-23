#!/usr/bin/env python3
"""
Construit le fichier des formes modernes par genre et par nombre, qui préremplit
la grille de paradigme.

Source : Lexique 3.83 (https://www.lexique.org), CC BY-SA 4.0 ; le fichier produit
garde cette licence. Une ligne par paradigme, colonnes séparées par des tabulations :
  A  masc. sing.  masc. plur.  fém. sing.  fém. plur.   (adjectifs)
  N  singulier    pluriel                               (noms, une ligne par genre)
Une forme absente de Lexique 3 laisse sa colonne vide.

Usage :
  python3 scripts/lexique/paradigmes.py --lexique Lexique383.tsv --out public/lexique/fr-paradigmes.txt.gz
"""
import argparse, collections, csv, gzip, sys

ap = argparse.ArgumentParser()
ap.add_argument('--lexique', required=True, help='Lexique383.tsv')
ap.add_argument('--out', required=True)
args = ap.parse_args()

# (catégorie, lemme) → (genre, nombre) → {forme: fréquence}
cells = collections.defaultdict(lambda: collections.defaultdict(dict))
with open(args.lexique, encoding='utf-8') as fh:
    for r in csv.DictReader(fh, delimiter='\t', quoting=csv.QUOTE_NONE):
        if r['cgram'] not in ('NOM', 'ADJ') or not r['ortho'].replace('-', '').replace("'", '').isalpha():
            continue
        f = float(r['freqlivres'] or 0) * 1000 + float(r['freqfilms2'] or 0)
        # genre ou nombre non précisé : la forme vaut pour les deux, à défaut d'une forme précisée
        sure = bool(r['nombre'])
        for g in r['genre'] or 'mf':
            for n in r['nombre'] or 'sp':
                c = cells[r['cgram'], r['lemme']][g, n]
                c[r['ortho']] = max((sure, f), c.get(r['ortho'], (False, 0)))

def best(c, lemma):
    # forme au nombre précisé, puis le lemme, puis la plus fréquente
    return min(c, key=lambda w: (not c[w][0], w != lemma, -c[w][1], w)) if c else ''

rows = set()
for (cat, lemma), v in cells.items():
    if cat == 'ADJ':
        rows.add(('A', *(best(v.get(k, {}), lemma) for k in (('m', 's'), ('m', 'p'), ('f', 's'), ('f', 'p')))))
        continue
    pairs = [(best(v.get((g, 's'), {}), lemma), best(v.get((g, 'p'), {}), lemma)) for g in 'mf']
    for s, p in pairs:
        # même singulier aux deux genres (enfant) : une seule ligne, la plus complète
        if (s or p) and not (not p and any(s == s2 and p2 for s2, p2 in pairs)):
            rows.add(('N', s, p))

out = ['\t'.join(r) for r in sorted(rows)]
head = ('# Formes modernes par genre et par nombre, pour la grille de paradigme de l’atelier Moderniser.\n'
        '# Source : Lexique 3.83 (New, Pallier et al.), CC BY-SA 4.0, https://www.lexique.org ; formes regroupées par lemme.\n'
        '# A : masc. sing., masc. plur., fém. sing., fém. plur. ; N : singulier, pluriel.\n')
with open(args.out, 'wb') as fh:
    fh.write(gzip.compress((head + '\n'.join(out) + '\n').encode('utf-8'), compresslevel=9, mtime=0))
print('paradigmes :', len(out), file=sys.stderr)
