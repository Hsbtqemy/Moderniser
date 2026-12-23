#!/usr/bin/env python3
"""
Construit le lexique fourni avec l'atelier.

Formes : dictionnaire Grammalecte (« classique »), au format Hunspell, tel que
LibreOffice le distribue (https://github.com/LibreOffice/dictionaries, dossier
fr_FR). Licence MPL 2.0.

Ordre des variantes : fréquences de Lexique 3 (colonne freqlivres, puis
freqfilms2), https://www.lexique.org. Licence CC BY-SA 4.0.

Étapes :
1. chaque entrée du dictionnaire est fléchie avec ses suffixes (les préfixes
   d'élision l', d', qu'… sont ignorés : l'atelier découpe les mots à
   l'apostrophe) ;
2. toutes les formes obtenues sont vérifiées par Hunspell lui-même
   (hunspell -G), qui écarte ce que le dépliage aurait produit en trop ;
3. on garde les formes en minuscules faites de lettres, y compris les formes
   composées, à trait d'union ou à apostrophe intérieurs (peut-être,
   aujourd'hui) : elles servent aux jonctions. Ni noms propres, ni sigles, ni
   chiffres ;
4. les formes sont rangées par clé sans accents ; dans une même clé, la plus
   fréquente d'abord.

Usage :
  python3 scripts/lexique/build.py --dic chemin/fr --lexique Lexique383.tsv --out public/lexique/fr-grammalecte.txt.gz
"""
import argparse, collections, gzip, os, re, subprocess, sys, unicodedata

ap = argparse.ArgumentParser()
ap.add_argument('--dic', required=True, help='chemin sans extension vers fr.dic / fr.aff')
ap.add_argument('--lexique', required=True, help='Lexique383.tsv')
ap.add_argument('--out', required=True)
args = ap.parse_args()

def flags_of(s):
    # FLAG long : deux caractères par drapeau
    return [s[i:i + 2] for i in range(0, len(s) - 1, 2)]

# ---------------------------------------------------------------- affixes
aff = open(args.dic + '.aff', encoding='utf-8').read().split('\n')
sfx = collections.defaultdict(list)
needaffix = forbidden = None
for line in aff:
    p = line.split()
    if not p:
        continue
    if p[0] == 'NEEDAFFIX':
        needaffix = p[1]
    elif p[0] == 'FORBIDDENWORD':
        forbidden = p[1]
    elif p[0] == 'SFX' and len(p) >= 5:
        flag, strip, add, cond = p[1], p[2], p[3], p[4]
        cont = []
        if '/' in add:
            add, c = add.split('/', 1)
            cont = flags_of(c)
        strip = '' if strip == '0' else strip
        add = '' if add == '0' else add
        sfx[flag].append((strip, add, re.compile('(?:' + cond + ')$') if cond != '.' else None, cont))

def expand(stem, fl, depth=0):
    out = []
    for f in fl:
        for strip, add, cond, cont in sfx.get(f, ()):
            if strip and not stem.endswith(strip):
                continue
            if cond is not None and not cond.search(stem):
                continue
            w = (stem[: len(stem) - len(strip)] if strip else stem) + add
            out.append(w)
            if depth == 0:
                sub = [c for c in cont if c in sfx]
                if sub:
                    out.extend(expand(w, sub, 1))
    return out

# ---------------------------------------------------------------- dépliage
cand = set()
lines = open(args.dic + '.dic', encoding='utf-8').read().split('\n')[1:]
for line in lines:
    if not line.strip():
        continue
    entry = line.split('\t')[0].split(' ')[0]
    if '/' in entry:
        stem, fs = entry.split('/', 1)
        fl = flags_of(fs)
    else:
        stem, fl = entry, []
    if forbidden in fl:
        continue
    if needaffix not in fl:
        cand.add(stem)
    cand.update(expand(stem, fl))

L = '[a-zàâäçéèêëîïôöùûüÿœæ]+'
LETTERS = re.compile("^" + L + "(?:[-']" + L + ")*$")
cand = sorted(w for w in cand if LETTERS.match(unicodedata.normalize('NFC', w)))
print('candidats :', len(cand), file=sys.stderr)

# ---------------------------------------------------------------- vérification par Hunspell
env = {**os.environ, 'LC_ALL': 'C.UTF-8', 'LANG': 'C.UTF-8'}
res = subprocess.run(['hunspell', '-i', 'UTF-8', '-d', args.dic, '-G'], input='\n'.join(cand), capture_output=True, text=True, env=env)
ok = set(unicodedata.normalize('NFC', w) for w in res.stdout.split('\n') if w)
forms = sorted(w for w in ok if LETTERS.match(w))
print('formes validées :', len(forms), file=sys.stderr)

# ---------------------------------------------------------------- fréquences
freq = collections.Counter()
with open(args.lexique, encoding='utf-8') as fh:
    head = fh.readline().rstrip('\n').split('\t')
    io, il, ifi = head.index('ortho'), head.index('freqlivres'), head.index('freqfilms2')
    for line in fh:
        p = line.rstrip('\n').split('\t')
        try:
            # livres d'abord : plus proches des textes à moderniser ; films pour départager
            freq[p[io]] += float(p[il]) * 1000 + float(p[ifi])
        except (ValueError, IndexError):
            pass

def key(w):
    w = w.replace('œ', 'oe').replace('æ', 'ae')
    return ''.join(c for c in unicodedata.normalize('NFD', w) if unicodedata.category(c) != 'Mn')

groups = collections.defaultdict(list)
for w in forms:
    groups[key(w)].append(w)
out = []
for k in sorted(groups):
    out.extend(sorted(groups[k], key=lambda w: (-freq.get(w, 0), w)))

head = ('# Lexique du français moderne pour l’atelier Moderniser.\n'
        '# Formes : Grammalecte 7.7, dictionnaire « classique » (Olivier R. et contributeurs), MPL 2.0, https://grammalecte.net\n'
        '# Ordre des variantes : fréquences de Lexique 3.83 (New, Pallier et al.), CC BY-SA 4.0, https://www.lexique.org\n'
        '# Une forme par ligne ; formes de même clé sans accents regroupées, la plus fréquente d’abord.\n')
data = (head + '\n'.join(out) + '\n').encode('utf-8')
os.makedirs(os.path.dirname(args.out), exist_ok=True)
with open(args.out, 'wb') as fh:
    fh.write(gzip.compress(data, compresslevel=9, mtime=0))
multi = sum(1 for g in groups.values() if len(g) > 1)
print('formes composées :', sum(1 for w in forms if '-' in w or "'" in w), file=sys.stderr)
print('clés :', len(groups), '· clés à plusieurs formes :', multi, '· taille :', len(data), 'octets, compressé', os.path.getsize(args.out), file=sys.stderr)
