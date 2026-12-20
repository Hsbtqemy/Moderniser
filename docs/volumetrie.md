# Volumétrie

Mesures du moteur sur le corpus **FreEM Norm** complet : 90 textes du XVIe au XVIIIe siècle, chaque ligne du corpus prise comme un paragraphe.

- **Texte** : 34 644 blocs, 443 153 mots, 33 377 formes distinctes, soit environ 1 500 pages.
- **Règles** : 11 règles, dont une à variantes, une liste de formes et une règle d'accents par lexique.
- **Lexique** : Lexique 3.83, 125 348 formes.
- **Machine** : conteneur Linux, processeur Xeon 2,1 GHz, Node.js 22.
- **Mode de mesure** : premier passage, sans cache chaud.

| Opération | Temps |
|---|---|
| Chargement du lexique | 213 ms |
| Découpage du texte | 529 ms |
| Nombre de candidats de chaque règle (11 règles) | 345 ms |
| Aperçu « ſ → s » (58 742 occurrences) | 83 ms |
| Application de « ſ → s » à toutes ses occurrences | 279 ms |
| Nombre de candidats après application | 239 ms |
| Aperçu « accents par lexique » après 5 règles (15 936 occurrences, dont 2 903 à variantes) | 341 ms |
| Fiche d'un mot (propositions et parcours) | < 1 ms |
| Mots ayant une proposition (navigation, 30 910 mots) | 114 ms |
| Texte modernisé complet | 267 ms |
| Enregistrement de l'état (2,8 Mo) | 74 ms |
| Reprise de l'état | 182 ms |

Mémoire : environ 410 Mo de tas avec ce lexique. C'est le point à améliorer à l'étape 3, en rangeant les jetons du texte de façon plus compacte.

## Comment c'est obtenu

- **Regroupement.** La forme modernisée d'un mot ne dépend que de sa forme d'origine et des décisions prises pour lui. Les mots sont donc regroupés par (forme, décisions). Au départ, il y a autant de groupes que de formes distinctes : 33 377 pour 443 153 mots.
- **Calculs gardés par groupe.** Pour chaque groupe, le moteur garde la forme du mot avant chaque règle et sa forme finale. Pour savoir si une règle change un mot, il suffit en général d'un seul appel : si la règle ne change pas la forme qu'elle reçoit, le résultat est la forme finale.
- **Calcul complet seulement en cas de changement.** La chaîne entière n'est recalculée que si la règle change quelque chose.

Pour refaire la mesure :

```bash
npm run bench -- --lexique chemin/vers/formes.txt
```
