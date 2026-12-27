# Moderniser

Atelier de modernisation de textes en français ancien, du XVe au XVIIIe siècle et au-delà.

L'outil aide un expert à produire la version modernisée d'un texte. Il fait gagner du temps sans rien décider à sa place :

- **le texte d'origine n'est jamais modifié** : la version modernisée est un nouveau document, modifiable à la main ;
- **rien ne s'applique sans décision** : une règle propose des changements, l'expert les vérifie et choisit lesquels appliquer, au mot, au paragraphe, à la section ou au texte entier ;
- **chaque décision est tracée** au journal et peut être annulée ;
- **pas d'intelligence artificielle** : les règles sont écrites par l'expert, dans l'outil ;
- **le texte reste chez l'expert** : l'application tourne dans le navigateur, sans serveur, et le travail s'enregistre dans un fichier.

**En ligne :** https://hsbtqemy.github.io/Moderniser/ (publié à chaque envoi sur `main`). Le texte ouvert ne quitte pas le navigateur.

Le cahier des charges et la maquette ont été rédigés avec Claude (documents privés, à demander au porteur du projet).

## État d'avancement

| Étape | Contenu | État |
|---|---|---|
| 1 | Moteur : règles, décisions, journal, tests et volumétrie | fait |
| 2 | Import (docx, odt, TEI, texte) et export (TEI, Word, projet, profil), avec la structure du texte | fait |
| 3 | Interface, reprise de la maquette ; mémoire réduite | fait |
| 4 | Lexique : Grammalecte, variantes classées par les fréquences de Lexique 3 | fait |
| 5 | Essai sur le texte réel, ajustements | à faire |

## Le moteur

Le code est dans [`src/engine`](src/engine).

| Fichier | Rôle |
|---|---|
| `text.ts` | Découpage du texte en blocs (titre, paragraphe, citation, vers, note) et en mots ; empreinte du texte ; sections. |
| `rules.ts` | Les règles écrites par l'expert : substitution de lettres (« ſ → s », « u → v entre voyelles »), liste de formes (« meſme = même »), accents d'après un lexique, jonctions de deux mots voisins (« celle ci » → « celle-ci », « long temps » → « longtemps »). Variantes (« a → à / a »), exceptions, position dans le mot, contexte, majuscules et minuscules indifférentes ou respectées. |
| `grid.ts`, `paradigms.ts` | Grille de paradigme : tire une règle de liste des formes rangées par genre, nombre et cas. |
| `near.ts` | Formes du texte proches d'une forme moderne, pour remplir la grille. |
| `lexicon.ts` | Lexique du français moderne : un mot qui existe n'est jamais modifié ; un mot qui ne diffère d'une forme moderne que par ses accents reçoit cette forme. |
| `joins.ts` | Jonctions proposées d'après le lexique : formes composées (« au dessus » → « au-dessus ») et mots grammaticaux soudés (« lors que » → « lorsque »), parmi les paires présentes dans le texte. |
| `forms.ts` | Table des formes établies : équivalences validées, fusion de deux tables, contrôle de cohérence du texte, règle tirée de la table. |
| `rest.ts` | Mots à vérifier à la main dans la version modernisée : inconnus du lexique, ou peut-être anciens (« teste » : tête). |
| `engine.ts` | Décisions de l'expert, aperçu des candidats d'une règle, propositions pour un mot, parcours d'un mot, corrections à la main, journal, annulation, enregistrement. |

Quelques points de fonctionnement :

- les règles s'appliquent **dans l'ordre de la liste** ; si une règle placée plus haut, pas encore appliquée, changerait le résultat, l'aperçu le signale (*peuuent* : « u → v » donne *pevvent*, mais *peuvent* si « uu → uv » est appliquée d'abord) ;
- une **liste de formes définitives** fixe la forme : les règles placées plus bas n'y touchent plus ;
- une **correction à la main** l'emporte sur les règles ;
- une **jonction** porte sur deux mots voisins une fois modernisés, séparés dans l'original par une espace, un trait d'union ou une apostrophe (jamais par une ponctuation, ni d'un bloc à l'autre). Une règle « celui, celle, ceux, celles + ci, là : trait d'union » couvre ainsi le genre, le nombre et toutes les graphies anciennes que les autres règles ramènent (*celuy cy*, *celles-cy*, *Celle la* → *Celle-là* : les accents ne comptent pas pour reconnaître un mot, la graphie écrite dans la règle est retenue). Des paires particulières (« quoy que = quoique / quoi que ») complètent, avec variantes. Le premier mot porte la décision : journal, annulation et enregistrement comme pour les autres règles ; l'export TEI note `<choice><orig>celle cy</orig><reg>celle-ci</reg></choice>` ;
- **annuler** une opération ne défait pas une décision prise depuis sur le même mot ;
- avec « majuscules et minuscules indifférentes », seules les vraies paires majuscule/minuscule sont rapprochées : « s » ne trouve pas le s long « ſ ».

### Volumétrie

Les mots sont regroupés par forme d'origine et par décisions prises ; chaque calcul est fait une fois par groupe. Sur le corpus FreEM complet (443 000 mots, environ 1 500 pages), voir [`docs/volumetrie.md`](docs/volumetrie.md) : chaque opération prend moins d'une demi-seconde.

## L'interface

Le code est dans [`src/app`](src/app) (Svelte 5). `npm run dev` lance l'atelier ; `npm run build` produit un site statique dans `dist/`, qui s'ouvre sans serveur d'application (GitHub Pages, Huma-Num ou un simple dossier).

- **Mes projets.** La page où l'on commence un projet (un texte chacun), où l'on reprend ceux qui sont gardés dans le navigateur, et où on les supprime ; le bouton « Mes projets », en haut de l'atelier, y ramène. Commencer un projet ne touche pas aux autres. Un nouveau projet part sans règles, ou reprend celles du projet ouvert si on le coche.
- **Mots à vérifier.** Une fois les règles appliquées, la liste des formes que le lexique ne connaît pas, et de celles qu'il connaît mais qui sont peut-être anciennes (« teste », « ceste »), avec leur contexte : on les corrige ou on les garde l'une après l'autre, au clavier. Les noms propres probables et les mots qu'une règle change encore sont à part.
- **Peu de réglages à l'arrivée.** À la première visite, on commence son projet ou on essaie l'exemple (texte et règles chargés ensemble). Tant qu'aucune règle n'existe, le volet de droite donne les premiers pas. La partie du texte travaillée, la navigation dans les propositions, la relecture et le journal n'apparaissent qu'une fois utiles ; la légende et les raccourcis sont derrière le bouton « ? » ; dans l'éditeur de règle, tout ce qui dépasse « remplacer… par… » est replié : « Options » (ouvertes d'emblée si la règle en utilise), « Autre type… » (lexique, jonction), « Vérifications ».
- **Trois colonnes.** À gauche, en onglets : les règles (partie du texte travaillée, liste dans l'ordre d'application, nombre d'occurrences), le plan (sections et blocs relus). Au centre, l'original verrouillé et la version modernisée, bloc à bloc. À droite, le volet de travail. Les volets latéraux se replient.
- **Aperçu avant application.** Un clic sur une règle montre ses changements dans la partie choisie (texte entier, chacune des sections qui contiennent le paragraphe courant — œuvre, partie, chapitre —, ou le paragraphe seul) : surlignés dans le texte, listés avec leur contexte, à cocher ou décocher, variantes à choisir mot par mot. Rien ne s'applique sans « Appliquer ». Le lexique aide à trier : un changement qui abîme un mot connu (*vouant* → *vovant*) est signalé, et « Décocher les N qui abîment un mot » les écarte d'un clic ; un changement qui, au bout des règles (celles du dessus pas encore appliquées, puis celles d'après, accents compris), ne donne aucun mot du lexique est signalé « inconnu », souvent faute d'une règle (*prouue* → *provve* : il manque uu → uv), et « Inconnus au bout d'abord » les fait remonter pour les revoir. Les mots à majuscule ne sont pas jugés. Une fois appliquée, l'aperçu de la règle suivante qui a des changements à proposer s'ouvre ; « Passer » y va sans rien appliquer.
- **Fiche du mot.** Un clic sur un mot : son parcours (chaque règle qui l'a changé, jonction comprise, qui se défait d'un clic), les propositions des règles (ici, ou partout), les autres formes du lexique, la correction à la main. Après une correction, l'atelier propose la même ailleurs, avec aperçu ; « En faire une règle » ouvre l'éditeur avec l'écart entre la forme donnée par les règles et la forme corrigée (*croyre* → *croire* : « y → i » ; *esté* → *été* : « es → é » en début de mot ; un écart de plus de trois lettres donne une liste de formes).
- **Analyser le texte.** Un assistant (une fenêtre, en une page : caractères, lettres u/v et i/j, graphies, accents, mots à lier ou à couper) propose des règles, sans intelligence artificielle. Il confronte les formes du texte au lexique moderne et mesure chaque transformation d'un catalogue (ſ → s, voyelles à tilde ou à trait, u → v entre voyelles, y final, s muet, -oit → -ait, -ict, sç, z final…). Il montre ce qu'elle rend reconnaissable et ce qu'elle abîmerait : les mots déjà modernes qu'elle toucherait, ou qu'elle rendrait méconnaissables alors qu'il ne leur manquait que les accents (*predictions* → *preditions*), deviennent des exceptions proposées ; les formes qui changent sans devenir reconnues se déplient au besoin. Chaque transformation tient en trois ou quatre lignes : ce qu'elle gagne (+) et abîme (−), quelques exemples (contexte au survol), les mots à ne pas toucher. Chaque transformation est mesurée après celles retenues avant elle, et après les règles déjà écrites ; certaines ont plusieurs versions (terminaisons seulement, ou partout), chacune avec son bilan. Seules les transformations présentes dans le texte sont proposées, et les caractères inconnus du catalogue sont signalés. Rien n'est appliqué : l'assistant écrit des règles, avec exceptions, exemples et contre-exemples tirés du texte ; chacune se vérifie ensuite dans son aperçu. Le bas de la page montre ce qui restera à traiter à la main. L'assistant se relance à tout moment (lien sous « Règles », ou depuis le volet de droite) : il analyse le texte tel que les règles existantes le laissent, sans les mots déjà corrigés à la main, et ne propose que ce qui manque. La rubrique « Mots à lier ou à couper » relève les mots séparés dans le texte et liés aujourd'hui, en deux règles : les formes sûres (*au dessus* → *au-dessus*, *long temps* → *longtemps*), et celles qui se lisent aussi en deux mots, à trancher au cas par cas (*quelque fois*, *peut être*, *sur tout*). Les suites ordinaires (*chez moi*, *par là*) ne sont pas proposées, ni les formes de trois mots (*vis à vis*) : une jonction en lie deux. Elle relève aussi les mots collés par élision, en deux listes : les sûrs (*lautre* → *l'autre*, *quil* → *qu'il*), et ceux qui se lisent aussi d'un seul tenant (*cest*, *quelle*, *lune*) ; si le texte écrit d'ordinaire l'apostrophe, seuls les cas évidents sont proposés. Code : [`src/engine/analyse.ts`](src/engine/analyse.ts), [`src/engine/joins.ts`](src/engine/joins.ts), [`src/engine/splits.ts`](src/engine/splits.ts).
- **Formes établies.** Une table d'équivalences validées (*connoissance* → *connaissance*), commune à tous les textes et gardée dans le navigateur ; lien sous « Règles ». Le s long et les majuscules ne distinguent pas deux formes anciennes. Une forme peut avoir plusieurs équivalents admis (*a* : *à*, *a*).
  - *Cohérence* (en tête d'Exporter) : les formes anciennes modernisées de plusieurs façons dans le texte, ou autrement que dans la table. « Unifier… » ouvre l'aperçu des occurrences à ramener à une seule forme ; « Tout admettre » les met dans la table. Seuls comptent les mots traités dont aucune règle ne propose plus de changement ; les mots joints sont laissés de côté.
  - *La table* : recherche, ajout (en lignes, par grille, ou depuis la fiche d'un mot avec « Établir »), retrait, import, téléchargement. Elle donne à chaque texte une règle de type liste, placée en tête et limitée à ses mots, qui la suit d'elle-même ; elle propose dans l'aperçu comme les autres et se désactive par « Proposer dans ce texte ». Les mots déjà traités gardent leur forme. Chaque changement de la table s'annule, tant que la page reste ouverte.
- **Éditeur de règle.** L'effet s'affiche dans le texte pendant la frappe ; une règle nouvelle se place avant la règle d'accents, qui doit passer en dernier ; une règle identique déjà écrite est signalée (« Existe déjà : règle 3 », qui l'ouvre) ; formes à exclure, exceptions, exemples et contre-exemples vérifiés, ordre d'application, et mots déjà traités dont la forme changerait. Les règles d'un profil partagé sont verrouillées : on les copie dans le texte pour les modifier, ou on les désactive pour ce texte.
- **Grille de paradigme.** Une règle de type liste, ou la table des formes établies, s'écrit en lignes ou en grille (« Saisir par genre et nombre ») : les formes anciennes, rangées par genre et par nombre, en face des formes modernes. « Remplir » donne les formes modernes d'un mot (Lexique 3) ; elles restent modifiables. Pour la case en cours, l'atelier propose les formes proches relevées dans le texte (*bone*, *buen* pour *bon*), avec leur nombre et leur contexte au survol ; un clic les place. Le rapprochement se fait par des règles d'écriture (y/i, u/v, consonnes doubles, s muet, l vocalisé…), sans intelligence artificielle : il y a des intrus, à laisser de côté. « Cas sujet et régime » ajoute une colonne pour l'ancien français. Une forme ancienne qui a plusieurs équivalents (*grant* : *grand*, *grande* ; *bons* : *bon*, *bons*) se choisit à chaque occurrence. La grille produit une liste ordinaire, seule lue par le moteur ; modifier cette liste à la main abandonne la grille.
- **Relecture et navigation.** Bloc relu (bouton « Relu ? » au survol du bloc, ou <kbd>R</kbd>) ou à revoir (s'il a changé depuis), filtre « non relus seulement », recherche (le s long est trouvé par « s »), proposition suivante et précédente.
- **Clavier.** <kbd>J</kbd> / <kbd>K</kbd> proposition suivante / précédente, <kbd>A</kbd> appliquer ici, <kbd>1</kbd>–<kbd>9</kbd> choisir une variante, <kbd>R</kbd> marquer le bloc relu, <kbd>/</kbd> rechercher, <kbd>N</kbd> nouvelle règle, <kbd>Entrée</kbd> créer la règle (dans l'éditeur) ou appliquer l'aperçu ouvert (l'aperçu de la règle suivante s'ouvre alors).
- **Enregistrement.** Chaque projet s'enregistre seul dans le navigateur, et le dernier ouvert reprend à la prochaine visite ; « Enregistrer le projet » le télécharge dans un fichier. Le journal garde chaque opération et permet de l'annuler.
- **Gros textes.** Seuls les blocs visibles sont dans la page. Sur 443 000 mots, chaque action prend moins d'une seconde et demie (voir [`docs/volumetrie.md`](docs/volumetrie.md)).

Pour essayer : « Essayer avec un exemple » sur la page d'accueil (deux textes de 1637 et 1641, en parties et chapitres, avec un profil de règles d'exemple).

## Le lexique fourni

La règle d'accents et les jonctions s'appuient sur un lexique du français moderne, fourni avec l'atelier : [`public/lexique/fr-grammalecte.txt.gz`](public/lexique) (1,1 Mo compressé, chargé en arrière-plan à l'ouverture).

- **Formes** : dictionnaire Grammalecte 7.7, « classique » (celui de LibreOffice). Chaque entrée est fléchie avec ses suffixes, chaque forme est vérifiée par Hunspell, puis on garde les formes en minuscules faites de lettres : 431 086 mots simples et 10 216 formes composées, à trait d'union ou à apostrophe (*peut-être*, *aujourd'hui*). Les mots soudés que l'atelier sait reconstituer (*longtemps*, *lorsque*) sont listés dans `src/engine/joins.ts` et vérifiés dans le lexique.
- **Ordre des variantes** : dans une même clé sans accents, la forme la plus fréquente d'après Lexique 3.83 vient en premier (*des* : des, dès, dés ; *pres* : près, prés). Dans la comparaison faite sur FreEM (avec les formes de Lexique 3), la variante la plus fréquente était la bonne dans environ 9 cas sur 10 ; l'expert choisit toujours.
- **Comportement** : un mot qui existe tel quel n'est jamais touché (*a*, *des*, *ou* restent des formes correctes : leurs cas se traitent par des règles de liste ou à variantes) ; un mot qui ne diffère d'une forme moderne que par ses accents la reçoit en proposition (*aprés* → *après*, *premiere* → *première*, *cét* → *cet*).
- **Autre lexique** : « Profil ou lexique… » (sous « Règles ») accepte un fichier texte, une forme par ligne (ou compressé). Il reste dans le navigateur ; « Revenir au lexique fourni », au même endroit, le retire.

Pour reconstruire le fichier (il faut Python 3 et Hunspell) :

```bash
git clone --depth 1 https://github.com/LibreOffice/dictionaries /tmp/lodict
```

```bash
python3 scripts/lexique/build.py --dic /tmp/lodict/fr_FR/fr --lexique chemin/vers/Lexique383.tsv --out public/lexique/fr-grammalecte.txt.gz
```

Les formes modernes de la grille de paradigme (`fr-paradigmes.txt.gz`, chargé seulement quand on remplit une grille) :

```bash
python3 scripts/lexique/paradigmes.py --lexique chemin/vers/Lexique383.tsv --out public/lexique/fr-paradigmes.txt.gz
```

Lexique 3.83 se télécharge sur [lexique.org](https://www.lexique.org). Sources et licences : [`public/lexique/LISEZMOI.txt`](public/lexique/LISEZMOI.txt).

## Import et export

Le code est dans [`src/io`](src/io). Tout se fait dans le navigateur ; rien n'est envoyé ailleurs.

**Import.** Word (`.docx`), OpenDocument (`.odt`), TEI (`.xml`), texte brut (`.txt`).

- La structure est reprise : titres et leur niveau, paragraphes, citations, vers, notes de bas de page rattachées à leur appel.
- La mise en forme utile est gardée : italique, gras, exposant (*M^r^*), y compris à l'intérieur d'un mot.
- Chaque style du document reçoit un rôle (titre 1 à 3, paragraphe, citation, vers, ou ignoré) ; le rôle est deviné d'après le nom du style et l'expert le corrige. Un paragraphe court entièrement en gras est signalé : c'est souvent un titre sans style.
- Un rapport d'import liste les blocs, les mots, les notes, les caractères anciens trouvés (ſ, &, voyelles tildées…) et les points à vérifier (deux sortes d'apostrophes, mises en forme non reprises).

**Export.** Le panneau part de l'usage : lire ou mettre en page, faire relire (chaque changement en révision), l'un et l'autre en Word ou en OpenDocument, publier une édition numérique (TEI) ; le reste est sous « Autres ». Là où la version se choisit, la question est la même : modernisé, original et, pour la TEI, les deux.

| Export | Contenu |
|---|---|
| TEI, les deux, en un fichier | Chaque mot changé en `<choice><orig>…</orig><reg>…</reg></choice>` ; `type` dit d'où vient la forme (règle, correction manuelle, variante choisie, forme conservée) et `ana` renvoie aux règles appliquées, listées dans l'en-tête. |
| TEI, les deux, en deux fichiers | Transcription de l'original et version modernisée, séparées. |
| TEI, modernisé ou original | Une seule version, sans `<choice>`. |
| Word ou OpenDocument | Version modernisée ou transcription de l'original. Styles (Titre 1 à 3, Citation, Vers), vraies notes de bas de page. |
| Word ou OpenDocument, pour relecture | Les deux versions : chaque changement est une révision que l'on peut accepter ou refuser dans Word ou LibreOffice. |
| Mots en attente | Tableau (tabulations, s'ouvre dans un tableur) : mot, propositions, règle, contexte. |
| Rapport | Règles dans l'ordre, mots touchés par chacune, bilan. |
| Texte brut | Version modernisée ou original, notes à la fin. |

Tous les exports peuvent se limiter à une portée (une section, un paragraphe) ; les notes suivent le paragraphe qui les appelle.

**Fichiers de travail.**

- Le **fichier de projet** garde le texte importé, les règles, les décisions, les corrections, le journal et la relecture. Au rechargement, une empreinte vérifie que les décisions portent bien sur ce texte.
- Le **fichier de profil** transporte un jeu de règles d'un texte à l'autre. Recharger une nouvelle version d'un profil montre d'abord ce qui change (règles ajoutées, modifiées dans leur effet ou leur seule description, retirées) ; les mots déjà traités dont la forme changerait gardent leur forme, marqués « conservée ».
- La **table des formes établies** se télécharge en `.tsv` (forme ancienne, forme moderne, textes d'origine) et se modifie dans un tableur. À l'import, des lignes « ancienne = moderne » sont lues aussi ; les désaccords avec la table en place se règlent un à un (garder, remplacer, les deux) avant la fusion. Elle n'est pas dans le fichier de projet, qui garde seulement la règle tirée d'elle.

Les tests relisent chaque export par l'import (même texte, même structure) et ouvrent le fichier Word dans pandoc.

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

L'exemple de l'atelier ([`src/app/exemple.txt`](src/app/exemple.txt), environ 7 700 mots) vient du même corpus : le *Discours de la méthode* (avertissement, première partie, début de la seconde) et l'*Introduction à la vie dévote* de François de Sales (éd. 1641 : oraison dédicatoire, première partie, chapitres I à VI, en extraits). Il est produit par [`scripts/exemple/build.py`](scripts/exemple/build.py), qui en décrit les choix : les paragraphes de la première partie du Discours sont ceux de l'édition, les autres sont regroupés de façon approximative, et les titres « Seconde partie » et « CHAPITRE n. Titre » sont mis en forme par l'atelier.

## Licence

Code : © 2026 Hsbtqemy, sous licence **EUPL 1.2** (European Union Public Licence), texte dans [`LICENSE`](LICENSE). Toutes les versions linguistiques de l'EUPL approuvées par la Commission européenne ont la même valeur ; la version française est sur le site de la Commission (Joinup, « EUPL text 1.2 »). En bref : chacun peut utiliser, copier, modifier et redistribuer l'outil, y compris le mettre en ligne ; une version modifiée qui est redistribuée ou mise en ligne doit l'être sous la même licence (ou une licence compatible listée en annexe), avec son code source.

Les données gardent leurs propres licences :

- le lexique fourni ([`public/lexique/LISEZMOI.txt`](public/lexique/LISEZMOI.txt)) : formes issues de Grammalecte (MPL 2.0), ordre des variantes tiré des fréquences de Lexique 3 (CC BY-SA 4.0) ;
- les formes modernes de la grille de paradigme (même fichier) : tirées de Lexique 3 (CC BY-SA 4.0) ;
- l'extrait de FreEM Norm et l'exemple de l'atelier qui en est tiré : CC BY 4.0 (voir « Données de test »).

Polices : EB Garamond et Inter, sous licence SIL Open Font License 1.1 (paquets Fontsource).
