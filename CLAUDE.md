# Moderniser — consignes pour Claude

À lire avant de travailler sur ce dépôt ; à mettre à jour à chaque étape (section « État »).

## Le projet

Atelier web d'aide à la **modernisation de textes en français ancien**, pour des experts (édition savante).
Il fait partie d'un projet plus large d'édition numérique (index, lexique, bibliographie, commentaires), mis en pause. Omeka S et Heurist sont écartés.

- Dépôt : https://github.com/Hsbtqemy/Moderniser
- Site : https://hsbtqemy.github.io/Moderniser/ (déployé à chaque push sur `main`, si les tests passent)
- Cahier des charges : https://claude.ai/artifact/PvJb5HH8CDqa4hS2DnVvXp
- Maquette : https://claude.ai/artifact/McLm8wPCSHkbZXdHzMgdmp
- Licence : EUPL 1.2, © Hsbtqemy. Les données gardent leurs licences : lexique (MPL 2.0 / CC BY-SA 4.0), FreEM (CC BY 4.0).

## Principes (ne pas transiger)

- **Pas d'IA.** Règles, lexique et mesures seulement.
- **L'expert valide tout.** Rien ne s'applique sans aperçu ni confirmation, et tout s'annule.
- **L'original n'est jamais modifié.** La version modernisée est un nouveau document, modifiable à la main.
- **Toutes les périodes du français**, de l'ancien français à aujourd'hui, pas seulement le XVIIe siècle.
- Gagner du temps : appliquer par phrase, par paragraphe ou au texte entier, chaque changement restant vérifiable.
- Une personne ; plusieurs projets, un texte chacun. Le travail se reprend.
- Les règles s'écrivent **dans l'outil**. Le texte de l'utilisateur n'est pas communiqué ; pour les essais, prendre des textes libres (FreEM, XVe–XVIIIe siècles).
- Pas de règle propre à un texte dans la configuration de base : le double « uu » est un exemple, c'est à l'utilisateur de le décider.

## Interface

- Style « l'usuel, soigné ». Ne pas multiplier les cadres ni les cartes.
- Polices EB Garamond et Inter, livrées avec le site (aucun appel extérieur). Couleurs : seulement les variables de `app.css`.
- Nombres et accords par `fmt` et `count` (`src/app/format.ts`) : pas de « mot(s) ». Apostrophe courbe et espaces insécables dans les textes affichés.
- **Pas de verbosité** : des textes courts, et une explication seulement là où elle sert.
- **L'assistant repère, il n'explique pas** : ni histoire de la langue, ni justification. Seulement ce qui aide à décider : comptages, exemples du texte, mots abîmés.
- Textes en français.

## Technique

- TypeScript, Vite, Svelte 5 (runes), Vitest, svelte-check.
- `npm run dev` pour lancer l'atelier, `npm test` pour les tests, `npm run check` pour les types, `npm run build` pour le site statique.
- Le moteur est dans `src/engine` et n'est pas réactif. Après chaque changement, `atelier.touch()` augmente `rev`.
  - `rules.ts` : types de règles `sub`, `list`, `lex` et `join` (jonctions).
  - `grid.ts` : la grille de paradigme, dont on tire une liste.
  - `near.ts` : formes du texte proches d'une forme moderne (écriture simplifiée, puis écart), proposées dans la grille.
  - `engine.ts` : décisions, aperçu (d'une règle : `candidates` ; de toutes : `overview`), journal, état.
  - `analyse.ts` : l'assistant.
  - `lexicon.ts` : le lexique.
  - `joins.ts` : jonctions d'après le lexique (listes « sûres » et « à trancher »).
  - `splits.ts` : mots collés par élision (« lautre »).
  - `rest.ts` : les mots à vérifier dans la version modernisée : inconnus du lexique, ou graphies anciennes qu'il prend pour un mot moderne (`OLD_SPELLINGS`, dans `lexicon.ts`).
  - `forms.ts` : la table des formes établies, la cohérence, et la règle qu'on en tire.
- Interface dans `src/app`, entrées et sorties dans `src/io` (import Word, ODT, TEI et texte ; export TEI, Word, OpenDocument et texte).
- Volumétrie : environ 443 000 mots (FreEM complet). Chaque opération doit rester sous une demi-seconde.

## Façon de travailler

- Pousser directement sur `main`. Messages de commit en français.
- Après chaque push, vérifier les deux workflows, « Tests » et « Site (GitHub Pages) ».
- Avant de pousser : `npm run check` sans erreur, tous les tests au vert, et un essai dans le navigateur (Playwright) pour l'interface.
- Ne pas lancer de scripts de dépôts tiers sans accord.
- En conversation, ne pas écrire de balises HTML comme `<kbd>` (elles ne s'affichent pas) : écrire **Entrée**, **N**.

## État (décembre 2026)

Fait :
- import et exports ;
- règles, aperçu, journal, profils de règles ;
- lexique Grammalecte, avec l'ordre de Lexique 3 ;
- assistant « Analyser le texte », relançable, en une seule page ;
- **un seul aperçu pour toutes les règles** (« Vérifier les changements », ouvert après l'assistant) : une ligne par forme, les cas douteux en tête, ce qui abîme un mot connu décoché, une seule opération au journal. Les jonctions viennent quand leurs deux mots sont modernisés. L'aperçu d'une seule règle s'ouvre en cliquant dessus. Chaque rubrique se coche ou se décoche d'un coup, par la case de son titre (`SectionHead.svelte`, commun à l'aperçu et à l'assistant) ;
- repérage dans l'aperçu, par le lexique : « abîme un mot connu » et « inconnu au bout » ;
- **jonctions** : « celle ci » → « celle-ci », soudures, paires particulières ;
- **jonctions d'après le lexique** : rubrique de l'assistant, formes sûres et cas à trancher (deux mots seulement ; « vis à vis », « c'est à dire » restent à faire) ;
- **table des formes établies** : gardée dans le navigateur, commune à tous les textes, importable et téléchargeable (`.tsv`) ; elle donne au texte ouvert une règle de type liste, placée en tête, qui la suit toute seule (`syncForms`) et se désactive dans la table ; les mots déjà traités gardent leur forme. On l'enrichit par « Établir » sur la fiche d'un mot, en lignes ou par grille. Le contrôle de cohérence, avec « Unifier… », est en tête d'Exporter ;
- **profils et lexique** : « Profil ou lexique… », sous « Règles », et Exporter. Les règles d'exemple ne viennent qu'avec le texte d'exemple ;
- **grille de paradigme** : saisie d'une liste par genre et nombre, cas sujet et cas régime en option ; formes modernes préremplies par Lexique 3, qui ne dit rien des cas : les formes anciennes sont proposées d'après le texte ou saisies par l'expert. Le moteur ne lit que la liste ;
- **catalogue du moyen et de l'ancien français** dans l'assistant : abréviations (ꝑ, q̃, ⁊…), consonnes muettes (-ault, faict, doubte, ung), u/v et i/j après consonne, graphies (couraige, cueur, conme, biau, puet…). Pas de choix de période ni de profil de départ : une entrée ne se montre que si elle fait gagner des formes sans en abîmer bien plus (`worthShowing`) ; `ask` marque celles que le lexique juge mal (« deus → dus »), jamais cochées d'office. Les choix d'office sont jugés au bout de toutes les propositions (`spoiled`) : ce qui abîmerait un mot, ou un nom propre, devient une exception ; `FALSE_FRIENDS` (lexicon.ts) tient les faux amis du lexique (« mout » n'est pas « moût »). Mesuré sur FreEM (graphies attendues connues) et sur des textes médiévaux libres : OpenMedFr (CC BY-NC-SA, hors du dépôt), incunables et manuscrits Gallic(orpor)a (CC BY 4.0) ;
- **oi prononcé ai** : terminaisons (-oit, -oient, -ois) et infinitifs (-noître, -paroître, et -oistre, -oitre) dans la même proposition ; jamais « oître » seul (croître, cloître). `HIDING` (lexicon.ts) écarte du lexique « avoient » (d’« avoyer »), qui cachait « avaient » ;
- **graphies longtemps oubliées** (relevées et mesurées sur FreEM : 95,2 → 97,8 % de mots justes d’office) : s muet après toute voyelle, jamais « ss » (`wide` : retenue malgré ses nombreuses exceptions, toutes connues du lexique) ; « i’ay » (`elided` : pas le chiffre romain) ; « je voy », joye, veu et receu, veuë, pauure, foible, vanger, prens, hazard, petits mots. Les **consonnes doubles ou simples** (fidelle, couroux) sont une liste tirée du texte (`build`) : une règle de lettres abîmerait trop de mots ;
- **une règle par proposition** : une règle `sub` peut enchaîner plusieurs remplacements (`more`, chacun avec sa position et son entourage) ; exceptions et vérifications sont communes. L'éditeur les liste et montre celui qu'on choisit ;
- **éditeur replié** : Lexique et Jonction sous « Autre type… », les vérifications dans un volet à part, ouvert si l'une échoue ;
- **mots collés** (`splits.ts`) : « lautre » → « l'autre », « quil » → « qu'il », avec les jonctions dans la rubrique « Mots à lier ou à couper ». Deux listes, placées en tête : une sûre, une au cas par cas (« cest », « quelle », « lune »). Hors des cas évidents, rien n'est proposé si le texte écrit d'ordinaire l'apostrophe (`writesSolid`) ; « l'autre » est connu si « autre » l'est.

- **passe de finition** (critères et détecteur d’[Impeccable](https://github.com/pbakaus/impeccable), hors du dépôt) : liste des règles groupée par profil, portée en menu, écrans étroits (volets rétrécis sous 1 180 px, empilés sous 900 px), Échap ferme les volets d’import et Exporter. Un mot du texte est un `<span role="button">`, pas un `<button>` : sinon la ligne se coupe après « l’ ».
- **Exporter par usage** : lire et faire relire (Word ou OpenDocument, le second en révisions), publier (TEI) en vue, le reste sous « Autres ». La version se choisit partout avec les mêmes mots (« Modernisé », « Original », « Les deux ») ; « Les deux » n’existe qu’en TEI, car pour un document c’est « Faire relire ».
- **Mes projets** (`Projects.svelte`) : page d’accueil, toujours accessible en haut à gauche. Chaque projet est gardé dans le navigateur sous son identifiant, sa fiche (`info:…`) à part, pour lister sans ouvrir les textes ; le travail d’avant la liste reste sous la clé `projet`. On ne quitte un projet qu’une fois enregistré (`leave`). Un nouveau projet part sans règles, sauf case cochée.
- **Mots à vérifier** (`rest.ts`, `Rest.svelte`) : bouton sous « Vérifier les changements », pour finir à la main ce que les règles laissent. Une ligne par forme absente du lexique (pris au pied de la lettre : un accent manquant compte), la plus fréquente d’abord ; à part, « Peut-être anciens » (`OLD_SPELLINGS` : « teste », « ceste », connus du lexique mais presque toujours anciens dans FreEM), les mots à majuscule et ceux qu’une règle change encore. **Entrée** corrige ou garde, puis ouvre la ligne suivante. Une correction va au journal ; « Garder » ne touche pas au texte et se note dans le projet (`gardes`), par forme.

Suite prévue : à décider avec l'utilisateur.

Plus tard :
- essai sur le vrai texte de l'utilisateur, fait par l'utilisateur ;
- choix de l'hébergement définitif (Huma-Num ou GitHub Pages).
