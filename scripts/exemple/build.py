#!/usr/bin/env python3
"""Construit le texte d'exemple de l'atelier (src/app/exemple.txt).

Deux textes du corpus FreEM Norm 2.0.0 (Gabay & Gambette, CC BY 4.0,
doi:10.5281/zenodo.5865427), colonne « original » seulement :

  - Descartes, Discours de la méthode (1637) : avertissement, première partie,
    début de la seconde ;
  - François de Sales, Introduction à la vie dévote (éd. 1641) : oraison
    dédicatoire, première partie, chapitres I à VI (le corpus n'en donne que
    des extraits).

Le corpus découpe le texte en segments (à peu près des phrases). Les
paragraphes de la première partie du Discours sont ceux de l'édition ; ailleurs,
les segments sont regroupés en paragraphes de façon approximative. Les titres
« Seconde partie » et le regroupement « CHAPITRE n. Titre » sont de l'atelier.

Format produit : « # », « ## », « ### » pour les titres, une ligne par
paragraphe. Usage :

  python3 scripts/exemple/build.py DESCARTES.tsv SALES.tsv > src/app/exemple.txt
"""
import re
import sys


def segs(path):
    out = []
    with open(path, encoding='utf-8') as f:
        for line in f:
            t = re.sub(r'\s+', ' ', line.split('\t')[0]).strip()
            if t:
                out.append(t)
    return out


def group(ss, min_len=450):
    """Regroupe des segments en paragraphes : on coupe après une phrase finie,
    devant une majuscule, une fois le paragraphe assez long."""
    paras, cur = [], []
    for s in ss:
        if cur and sum(len(x) for x in cur) >= min_len and re.search(r'[.!?]$', cur[-1]) and s[:1].isupper():
            paras.append(' '.join(cur))
            cur = []
        cur.append(s)
    if cur:
        paras.append(' '.join(cur))
    return paras


def descartes(ss):
    # numéros de segments (à partir de 1) où commence un paragraphe
    first = [8, 13, 17, 19, 21, 25, 29, 36, 38, 43, 47, 49, 50, 51, 52, 53, 58, 61]
    second = [63, 70, 73, 75, 83]
    out = ['# Descartes, Discours de la méthode (1637)', ' '.join(ss[0:7]), '## Premiere partie']
    starts = first + [63]
    for a, b in zip(starts, starts[1:]):
        out.append(' '.join(ss[a - 1:b - 1]))
    out.append('## Seconde partie (début)')
    starts = second + [len(ss) + 1]
    for a, b in zip(starts, starts[1:]):
        out.append(' '.join(ss[a - 1:b - 1]))
    return out


def sales(ss):
    out = ['# François de Sales, Introduction à la vie devote (1641)']
    i = 0
    # oraison dédicatoire
    assert ss[0].startswith('ORAISON')
    out.append('## ' + ss[0])
    j = next(k for k, s in enumerate(ss) if s.startswith('PREMIERE PARTIE'))
    out += group(ss[1:j])
    out.append('## ' + ss[j])
    i = j + 1
    body = []
    while i < len(ss):
        if i + 1 < len(ss) and re.match(r'^CHAPITRE [IVX]+\.?$', ss[i + 1]):
            if ss[i + 1].startswith('CHAPITRE VII'):
                break  # chapitre coupé dans le corpus
            out += group(body)
            body = []
            out.append('### ' + ss[i + 1] + ' ' + ss[i])
            i += 2
            continue
        body.append(ss[i])
        i += 1
    out += group(body)
    return out


if __name__ == '__main__':
    lines = descartes(segs(sys.argv[1])) + sales(segs(sys.argv[2]))
    sys.stdout.write('\n'.join(lines) + '\n')
