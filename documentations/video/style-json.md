# Styles et composition du texte

Les catalogues TypeScript de `src/lib/classes/styles/definitions/` décrivent les valeurs initiales,
les bornes, les options et les métadonnées des panneaux. Les projets et les presets enregistrent
toujours leurs données en JSON.

| Module                 | Cibles                                                                |
| ---------------------- | --------------------------------------------------------------------- |
| `styles.ts`            | Sous-titres de récitation, discours et traductions                    |
| `globalStyles.ts`      | Composition, anticollision, habillage, numérotation et superpositions |
| `customText.ts`        | Textes libres de la timeline                                          |
| `compositeStyles.ts`   | Apparence et transformations des textes imbriqués                     |
| `animations.ts`        | Schéma et emplacements des animations du texte                        |
| `../textProperties.ts` | Propriétés de composition partagées avec l’inspecteur                 |

## Du catalogue au projet

- `definitions/types.ts` vérifie les valeurs selon le type de contrôle. `StyleName` est déduit des
  identifiants des catalogues.
- `StyleDefinitionCatalog` fournit des copies indépendantes. `VideoStyleFactory` crée les instances
  et applique les réglages propres au projet et à sa disposition.
- `styleDocument.ts` enregistre pour chaque cible son identifiant, les valeurs de base dans
  `values`, les courbes non vides dans `curves` et, pour les projets, les surcharges dans
  `overrides` et `overrideKeyframes`. Un composite contient à son tour ses valeurs et courbes. Seuls
  les emplacements d’animation vides sont omis parmi les valeurs de base.
- `editor/session/projectFile.ts` utilise ce format pour la sauvegarde, les archives et la
  réouverture. `VideoStylePresetSerializer` sélectionne les textes et images à exporter. Les presets
  excluent les surcharges propres aux sous-titres du projet source. Leur application conserve celles
  de la destination.
- À la lecture, les définitions installées fournissent les contrôles, contraintes et propriétés
  nouvelles. Une valeur numérique hors des bornes d'édition reste intacte. Une valeur de type
  incompatible interrompt la lecture en indiquant la propriété concernée. Conserver les identifiants
  pour un changement de libellé. Les identifiants retirés sont ignorés.

## Animation et montage

`core/keyframes.ts` recherche les clés par dichotomie. Les nombres et couleurs sont interpolés entre
deux clés. Les autres valeurs restent stables jusqu'à la clé suivante. Hors de la courbe, la
première ou la dernière clé prévaut. La valeur de base sert sans clé. `StylesData` sélectionne la
courbe locale, puis la valeur locale, puis la propriété globale. Un groupe peut donc mélanger des
valeurs fixes et des courbes. Les clips vidéo, image, audio et texte libre conservent leurs durées
et courbures de fondu dans `adjustments`, hors des propriétés animables. Les textes libres démarrent
avec 500 ms par côté. Réinitialiser un fondu efface aussi sa courbure. Une coupe limite la durée
effective sans écraser la durée enregistrée. En cas de chevauchement, Rust retient le minimum des
deux courbes. Les sous-titres gardent leurs fondus de style animables.

Les médias utilisent des temps locaux. Les clés des styles sont exprimées en millisecondes du
projet. `editor/timeline/timelineStyles.ts` décale les clés individuelles avec leur clip et
échantillonne les bornes des fragments lors des coupes. Les clés globales restent au même instant du
montage, sauf lors d'un recadrage de tout le projet.

Les textes de la bibliothèque sont des `CustomTextClip`. Le début et la fin du clip définissent sa
présence. Les balises coraniques restent dans le texte et sont résolues dans la scène. Les plages
propres aux habillages globaux restent gérées par `TimedOverlayRanges`.

`services/styles/imageClips.ts` gère les images des pistes vidéo incluses dans un preset. Les logos
permanents utilisent la durée de l'audio. Le réglage `naturalSize` conserve la taille d'origine et
`aboveOverlay` permet d'insérer le média parmi les calques de texte. Les presets V4 séparent les
deux produits et excluent la riwaya et les surcharges de clips. Ils conservent les déclarations CSS
compatibles avec le moteur natif et autonomes. Le formulaire signale les propriétés écartées. La
sélection est filtrée avant la collecte des images et polices. Le manifeste portable les référence
par empreinte SHA-256. Seul l’export autonome inclut les fichiers dans le JSON. Les copies locales
utilisent le dossier durable V4 `preset-files/<produit>` et les polices importées de QC. L’aperçu
appelle la même opération sur une copie du projet. Après préparation, la confirmation applique le
format, les styles et les éléments retenus en une transaction d’historique.

## Sélection et édition

Sur ordinateur, les onglets Vidéo, Style et Animations partagent la sélection, la portée, la
timeline, le lecteur natif et l’inspecteur. Style ajoute les panneaux des catalogues et la
bibliothèque. Le bouton Composition du lecteur ouvre les réglages vidéo et l’anticollision. L’onglet
Éléments de la bibliothèque donne accès aux habillages indépendants. Le sélecteur de l’inspecteur ne
contient que les pistes de sous-titres.

Chaque effet de `editor/styles/styleEffects.ts` ne modifie que les propriétés de sa catégorie, en
une opération d’historique. Les préréglages personnels sont enregistrés dans les préférences. Le
survol fournit des valeurs temporaires au lecteur natif seul. Le projet et les exports utilisent
toujours les valeurs validées.

`editor/selection/textSelection.svelte.ts` associe la cible de prévisualisation à la sélection de la
timeline. La portée est propre au projet ouvert et commence en mode global. Une traduction est
identifiée par son édition. Le discours utilise la cible source `arabic` pour la disposition du
paragraphe, avec ses styles de citations et de passages coraniques. Les groupes fusionnés sont
résolus pour la cible sélectionnée.

L’inspecteur et les gestes passent par `StyleMutationService` et l’historique de session. Un
déplacement applique le même delta à chaque clip, en conservant les différences locales. La
réinitialisation locale retire les valeurs et les images clés des seuls clips concernés.

Le projet conserve la référence du preset global sur sa première propriété et les références locales
dans `quickPresets`, avec les derniers réglages personnalisés. La sélection des Quick Presets
compare les courbes entières et ignore l’interrupteur de la catégorie. Les JPEG personnels sont
remplacés avec leurs valeurs dans les préférences.

Pour régénérer les vignettes intégrées après un changement de preset ou du moteur, lancer
l’application de développement Windows avec
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9421` dans un terminal temporaire
puis exécuter `node scripts/effect-thumbnails.mjs` à la racine. Fermer cette instance après la
génération et versionner les JPEG de `static/styles/effects/`.

## Animations de texte

Les onglets Style et Animations partagent les mêmes commandes dans
`src/lib/editor/styles/animations.ts`. Sur les sous-titres, `animationScope` reprend la sélection de
`effectScope` et rattache les citations intégrées d’un discours à leur paragraphe. Une piste de
traduction possède son propre jeu d’animations. Les textes libres et les titres utilisent leurs
propriétés composites. `supportsAnimation` vérifie la présence de l’effet sur la cible.

| Famille                                  | Propriété de style             | Variantes              |
| ---------------------------------------- | ------------------------------ | ---------------------- |
| Entrée et sortie                         | `animation-0`, `animation-1`   | 32 mouvements partagés |
| Boucle                                   | `animation-2`                  | 16                     |
| Fond de ligne, lueur, fond, bordure      | `animation-3` à `animation-6`  | 8 par famille          |
| Contour, ombre, néon, filtres, mot à mot | `animation-7` à `animation-11` | 8 par famille          |

Chaque propriété contient une définition JSON sous forme de chaîne, par exemple
`{"variant":1,"duration":500,"delay":100,"easing":"easeOut"}`. Les durées et délais sont en
millisecondes. L’origine est une paire de coordonnées normalisées dans le cadre. Le décalage entre
unités est une fraction de la durée. `repeat: 0` indique une répétition continue. `sync: "word"`
exige des repères réels et une correspondance des mots pour la traduction. Voir
[le moteur de rendu](rendering.md) pour l’évaluation temporelle et la composition des effets.

Les boucles et effets acceptent plusieurs variantes distinctes par famille. La première définition
porte la liste `additional` des suivantes dans leur ordre d’application. Par exemple,
`{"variant":1,"sync":"word","additional":[{"variant":4,"sync":"word"}]}` associe la lecture
cumulative et le soulèvement du mot. Chaque variante garde ses propres réglages. La coche de la
vignette retire uniquement cette variante et « No animation » vide la famille. L’entrée et la sortie
restent exclusives.

Le document omet les emplacements globaux vides. Une surcharge locale vide masque l’animation
globale. `inheritAnimation` enlève la surcharge d’une seule famille. La désactivation conserve les
réglages avec `enabled: false`. Une valeur `null` renvoyée par `getAnimation` indique une sélection
mixte. Les presets de Style complets reprennent les définitions globales des cibles exportées. Les
compositions personnelles et les favoris résident dans les préférences `animationPresets` et
`animationFavorites`.

`combinationPatch` résout la liste des animations et des interrupteurs nécessaires. Le mode complet
ajoute les seules propriétés de `look` appartenant aux catégories concernées. L’inspecteur, le
survol temporaire via `effectPreview` et l’application utilisent cette même liste. Une seule
transaction de la session regroupe les mutations du document. La définition ne génère aucune courbe.
Pour les propriétés visuelles déjà animées, `StyleMutationService` garde son comportement d’édition
au temps courant.

### Ajouter une variante

1. Dans `classes/styles/definitions/animations.ts`, augmenter le nombre de variantes de la famille
   dans `animationVariantCounts`. L’indice de la nouvelle variante est l’ancien nombre. Pour une
   entrée ou sortie, mettre à jour les deux familles. Conserver les indices déjà utilisés.
2. Adapter `defaultAnimation` dans `editor/styles/animations.ts` si la variante demande une unité,
   une synchronisation ou un nombre de répétitions particulier. Dans
   `components/projectEditor/tabs/animations/AnimationLibrary.svelte`, adapter au besoin les groupes
   de huit variantes et leur libellé. Vérifier les réglages pertinents dans
   `AnimationControls.svelte`.
3. Déclarer le nom `f{famille}v{indice}` dans `i18n/{en,fr,ar,id}/style/animationNames.ts`. La
   sortie utilise les noms d’entrée. Pour une composition, ajouter un appel à `mix` dans
   `combinations` et un libellé `mix{indice}` dans chaque langue. Le premier argument de `mix`
   associe les familles aux variantes, le second précise le rendu visuel facultatif.
4. Implémenter le rendu dans `src-tauri/src/render/text/motion.rs` ou `paint.rs` et, si nécessaire,
   `src-tauri/src/render/shaders/text.wgsl`. Utiliser l’horloge de `text/timing.rs` et conserver les
   glyphes et lignes déjà composés. Étendre le test de pixels `animation_catalogue_pixels` et les
   assertions de catalogue dans `tests/server/lib/editor/styles/animations.spec.ts`.
5. Avec l’application de développement Windows lancée sur le port 5173 et le port de débogage
   WebView2 temporaire 9421 indiqué plus haut, exécuter `node scripts/animation-thumbnails.mjs`.
   Vérifier les JPEG de `static/styles/animations/` puis fermer l’instance de débogage. Chaque bande
   de vingt images est produite par `render_preset_preview`. Les cartes chargent les bandes à la
   demande et ne les animent qu’au survol ou au focus clavier. Le texte et les repères de la
   vignette sont des données de démonstration isolées du projet.
6. Lancer `npm run verify`, `npm run i18n:audit`, les tests navigateur de l’éditeur et les tests
   Rust de rendu. Comparer un aperçu et un export aux mêmes instants, y compris sur un clip court.

## Rendu

`nativeCaptions.ts` et `nativeDecorations.ts` préparent les données de scène. Rust compose les
lignes avant la mise à l’échelle et la rotation. La largeur est un pourcentage de la composition,
les positions et hauteurs sont en pixels logiques et les ancres sont des pourcentages du cadre. La
hauteur suit le contenu quand l’ajustement est désactivé. La contrainte de lignes reste
indépendante.

La géométrie native fournit le cadre, l’encre, la matrice, le décalage d’anticollision et la taille
de police obtenue. La prévisualisation utilise ces données pour les interactions. Les exports et
vignettes passent par le même moteur de rendu.

## Ajouter une propriété

1. Déclarer la propriété dans le catalogue pertinent, en réutilisant les définitions partagées.
2. Ajouter son nom et sa description dans les modules de traduction anglais, français, arabe et
   indonésien.
3. Vérifier la résolution globale et locale et l’édition dans le panneau pertinent. Pour une
   propriété visuelle, vérifier sa transmission à la scène et son application dans Rust.
4. Couvrir les valeurs par défaut, le preset et la réouverture. Exécuter `npm run verify`,
   `npm run i18n:audit`, `npm run test:browser -- --run` et les tests Rust concernés.
