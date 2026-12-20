# Données de test

| Fichier | Contenu | Source et licence |
|---|---|---|
| `freem-descartes-1637.tsv` | Descartes, *Discours de la méthode* (1637), début : texte d'origine (colonne 1) et version normalisée (colonne 2), une ligne par segment. | Corpus **FreEM Norm** 2.0.0, Simon Gabay et Philippe Gambette, DOI [10.5281/zenodo.5865427](https://doi.org/10.5281/zenodo.5865427), fichier `Descartes1637_Discours_btv1b86069594_corrected_numb_seg_convert_replace.tsv`. Licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Texte source : Gallica, btv1b86069594. Fichier repris sans modification. |
| `descartes-1637.txt` | Quatre paragraphes du même texte, utilisés par la maquette. | Même source (FreEM Norm, CC BY 4.0), segments regroupés en paragraphes. |
| `lexique-demo.txt` | Petit lexique d'essai (233 formes modernes) repris de la maquette. | Écrit pour le projet. Le vrai lexique (Grammalecte, fréquences de Lexique 3) arrive à l'étape 4. |
| `maquette-reference.json` | Résultats de la maquette sur `descartes-1637.txt` (nombre de candidats par règle, texte obtenu), pour vérifier que le moteur donne les mêmes. | Produit par la maquette. |

## `io/` : fichiers d'import

- `descartes-pandoc.docx`, `descartes-pandoc.odt` : quelques phrases du même extrait, mises en forme (titres, italique, gras, exposant, note, citation) puis converties par pandoc. Une note et une citation ont été ajoutées pour l'essai.
- `essai-main.docx`, `essai-main.odt`, `essai-tei.xml`, `essai.txt` : petits fichiers écrits à la main pour les cas particuliers (styles, gras court, italique dans un mot, vers).
