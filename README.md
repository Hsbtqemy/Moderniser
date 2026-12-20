# Moderniser

Atelier de modernisation de textes en français ancien, du XVe au XVIIIe siècle et au-delà.

L'outil aide un expert à produire la version modernisée d'un texte. Il fait gagner du temps sans rien décider à sa place :

- **le texte d'origine n'est jamais modifié** : la version modernisée est un nouveau document, modifiable à la main ;
- **rien ne s'applique sans décision** : une règle propose des changements, l'expert les vérifie et choisit lesquels appliquer, au mot, au paragraphe, à la section ou au texte entier ;
- **chaque décision est tracée** au journal et peut être annulée ;
- **pas d'intelligence artificielle** : les règles sont écrites par l'expert, dans l'outil ;
- **le texte reste chez l'expert** : l'application tourne dans le navigateur, sans serveur, et le travail s'enregistre dans un fichier.

Le cahier des charges et la maquette ont été rédigés avec Claude (documents privés, à demander au porteur du projet).

## État d'avancement

| Étape | Contenu | État |
|---|---|---|
| 1 | Moteur : règles, décisions, journal, tests et volumétrie | fait |
| 2 | Import (docx, odt, TEI, texte) et export (TEI, Word, projet, profil), avec la structure du texte | à faire |
| 3 | Interface, reprise de la maquette | à faire |
| 4 | Lexique : Grammalecte, variantes classées par les fréquences de Lexique 3 | à faire |
| 5 | Essai sur le texte réel, ajustements | à faire |

## Le moteur

Le code est dans [`src/engine`](src/engine).

| Fichier | Rôle |
|---|---|
| `text.ts` | Découpage du texte en blocs (titre, paragraphe, citation, vers, note) et en mots ; empreinte du texte ; sections. |
| `rules.ts` | Les règles écrites par l'expert : substitution de lettres (« ſ → s », « u → v entre voyelles »), liste de formes (« meſme = même »), accents d'après un lexique. Variantes (« a → à / a »), exceptions, position dans le mot, contexte, majuscules et minuscules indifférentes ou respectées. |
| `lexicon.ts` | Lexique du français moderne : un mot qui existe n'est jamais modifié ; un mot qui ne diffère d'une forme moderne que par ses accents reçoit cette forme. |
| `engine.ts` | Décisions de l'expert, aperçu des candidats d'une règle, propositions pour un mot, parcours d'un mot, corrections à la main, journal, annulation, enregistrement. |

Quelques points de fonctionnement :

- les règles s'appliquent **dans l'ordre de la liste** ; si une règle placée plus haut, pas encore appliquée, changerait le résultat, l'aperçu le signale (*peuuent* : « u → v » donne *pevvent*, mais *peuvent* si « uu → uv » est appliquée d'abord) ;
- une **liste de formes définitives** fixe la forme : les règles placées plus bas n'y touchent plus ;
- une **correction à la main** l'emporte sur les règles ;
- **annuler** une opération ne défait pas une décision prise depuis sur le même mot ;
- avec « majuscules et minuscules indifférentes », seules les vraies paires majuscule/minuscule sont rapprochées : « s » ne trouve pas le s long « ſ ».

### Volumétrie

Les mots sont regroupés par forme d'origine et par décisions prises ; chaque calcul est fait une fois par groupe. Sur le corpus FreEM complet (443 000 mots, environ 1 500 pages), voir [`docs/volumetrie.md`](docs/volumetrie.md) : chaque opération prend moins d'une demi-seconde.

## Utilisation

Il faut [Node.js](https://nodejs.org) 20 ou plus.

```bash
npm install
```

```bash
npm test
```

```bash
npm run check
```

```bash
npm run dev
```

Test de volume, sur le corpus FreEM complet (non inclus dans le dépôt) :

```bash
git clone --depth 1 https://github.com/FreEM-corpora/FreEMnorm corpus/freemnorm
```

```bash
npm run bench
```

Avec un lexique de formes modernes (une forme par ligne) :

```bash
npm run bench -- --lexique chemin/vers/formes.txt
```

## Données de test

Le dépôt contient un extrait du corpus **FreEM Norm** (Simon Gabay, Philippe Gambette, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), DOI [10.5281/zenodo.5865427](https://doi.org/10.5281/zenodo.5865427)) : le début du *Discours de la méthode* de Descartes (1637). Détails dans [`tests/fixtures/README.md`](tests/fixtures/README.md).

## Licence

À choisir. Le lexique retenu (Grammalecte) est sous MPL 2.0, les fréquences de Lexique 3 sous CC BY-SA 4.0 : la licence du projet devra en tenir compte.
