# Volumétrie

Mesures du moteur sur le corpus **FreEM Norm** complet : 90 textes du XVIe au XVIIIe siècle, chaque ligne du corpus prise comme un paragraphe.

- **Texte** : 34 644 blocs, 443 153 mots, 33 377 formes distinctes, soit environ 1 500 pages.
- **Règles** : 11 règles, dont une à variantes, une liste de formes et une règle d'accents par lexique.
- **Lexique** : Lexique 3.83, 125 348 formes (tableau ci-dessous) ; avec le lexique fourni (Grammalecte, 431 086 formes), voir plus bas.
- **Machine** : conteneur Linux, processeur Xeon 2,1 GHz, Node.js 22.
- **Mode de mesure** : premier passage, sans cache chaud.

| Opération | Temps |
|---|---|
| Chargement du lexique | 275 ms |
| Découpage du texte | 626 ms |
| Nombre de candidats de chaque règle (11 règles) | 501 ms |
| Aperçu « ſ → s » (58 742 occurrences) | 109 ms |
| Application de « ſ → s » à toutes ses occurrences | 338 ms |
| Nombre de candidats après application | 308 ms |
| Aperçu « accents par lexique » après 5 règles (15 936 occurrences, dont 2 903 à variantes) | 448 ms |
| Fiche d'un mot (propositions et parcours) | < 1 ms |
| Mots ayant une proposition (navigation, 30 910 mots) | 123 ms |
| Texte modernisé complet | 263 ms |
| Enregistrement de l'état (2,8 Mo) | 103 ms |
| Reprise de l'état | 162 ms |

Les temps varient d'un passage à l'autre de 20 à 30 % sur cette machine partagée.

**Mémoire** : 110 Mo de tas gardés par le texte, le lexique et le moteur, après ramasse-miettes (mesure faite avec `--expose-gc`, ce que fait `npm run bench`). Le premier chiffre publié, 410 Mo, comptait aussi les objets temporaires des mesures. Depuis, les jetons du texte sont rangés dans des tableaux compacts (début, bloc, mot ou non) au lieu d'un objet par jeton : le texte découpé passe de 66 Mo à 6 Mo.

## Avec le lexique fourni (Grammalecte)

| Opération | Temps |
|---|---|
| Chargement du lexique (décompression et rangement) | 983 ms |
| Nombre de candidats de chaque règle | 446 ms |
| Aperçu « accents par lexique » après 5 règles (15 135 occurrences, dont 2 710 à variantes) | 399 ms |

Mémoire : 139 Mo de tas, dont environ 30 Mo pour le lexique. Seules les clés qui ont plusieurs formes, ou une forme accentuée, sont rangées à part ; les autres formes ne sont gardées qu'une fois. Dans le navigateur, le lexique est prêt environ 1,5 s après l'ouverture de la page, sans bloquer le travail.

## Dans l'interface

Mesures dans Chromium (sans écran), sur le même corpus ouvert comme fichier texte, avec le profil d'exemple :

| Action | Temps |
|---|---|
| Lecture et vérification du fichier | 0,9 s |
| Ouverture du texte | 0,8 s |
| Aperçu « ſ → s » | 0,4 s |
| Application à toutes les occurrences | 0,5 s |
| Proposition suivante (J) | < 0,1 s |
| Appliquer ici (A) | 0,3 s |
| Recherche dans tout le texte | 0,5 s |
| Modification d'une règle dans l'éditeur, effet affiché | 0,7 s |
| Reprise du travail au rechargement de la page | 1,6 s |

Tas JavaScript de la page : environ 105 Mo. Seuls les blocs visibles sont dans la page (liste virtuelle) ; le défilement reste immédiat.

## Formes établies

Même corpus, dans Chromium, après trois règles appliquées à tout le texte ; table de 1 464 formes :

| Opération | Temps |
|---|---|
| Relevé des formes et contrôle de cohérence | 51 ms |
| Proposer la table dans le texte (règle et aperçu) | 168 ms |
| Mettre à jour la règle après un changement de la table | 406 ms |
| Ouverture de la fenêtre | 0,25 s |

## Assistant « Analyser le texte »

Même corpus (443 000 mots, 33 268 formes distinctes), dans Chromium :

| Action | Temps |
|---|---|
| Ouverture : analyse complète et réponses par défaut | 3,8 s |
| Cocher ou décocher une proposition du milieu du questionnaire | 0,6 s |
| Changer une proposition de la fin (accents, z final) | moins de 0,1 s |

L'analyse travaille sur les formes distinctes, non sur les mots. Elle garde en mémoire l'état du texte avant chaque proposition : une réponse changée ne fait recalculer que les propositions placées après. Sur un texte de quelques milliers de mots, tout est immédiat.

## Comment c'est obtenu

- **Regroupement.** La forme modernisée d'un mot ne dépend que de sa forme d'origine et des décisions prises pour lui. Les mots sont donc regroupés par (forme, décisions). Au départ, il y a autant de groupes que de formes distinctes : 33 377 pour 443 153 mots.
- **Calculs gardés par groupe.** Pour chaque groupe, le moteur garde la forme du mot avant chaque règle et sa forme finale. Pour savoir si une règle change un mot, il suffit en général d'un seul appel : si la règle ne change pas la forme qu'elle reçoit, le résultat est la forme finale.
- **Calcul complet seulement en cas de changement.** La chaîne entière n'est recalculée que si la règle change quelque chose.

Pour refaire la mesure :

```bash
npm run bench -- --lexique chemin/vers/formes.txt
```

## Jonctions d'après le lexique

Même corpus, lexique fourni, mesuré dans Node.js :

| Opération | Temps |
|---|---|
| Recherche des paires du texte (60 sûres, 936 occurrences ; 102 à trancher, 860 occurrences) | 55 à 80 ms |
| Aperçu des deux règles de jonction, à froid | 190 à 230 ms |
| Application ou annulation | < 5 ms |
| Premier comptage des candidats, 13 règles dont 2 jonctions (`npm run bench`) | 430 à 500 ms |
| Premier comptage, 26 règles (24 de l'assistant et 2 jonctions) | 600 à 650 ms, dont environ 455 ms sans les jonctions |
| Comptages suivants, 26 règles | 280 à 440 ms |

Avec toutes les règles de l'assistant, le tout premier comptage dépasse donc un peu la demi-seconde.
