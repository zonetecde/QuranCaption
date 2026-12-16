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
| `../textProperties.ts` | Propriétés de composition partagées avec l’inspecteur                 |

## Du catalogue au projet

- `definitions/types.ts` vérifie les valeurs selon le type de contrôle. `StyleName` est déduit des
  identifiants des catalogues.
- `StyleDefinitionCatalog` fournit des copies indépendantes. `VideoStyleFactory` crée les instances
  et applique les réglages propres au projet et à sa disposition.
- `styleDocument.ts` enregistre pour chaque cible son identifiant, les valeurs de base dans
  `values`, les courbes non vides dans `curves` et, pour les projets, les surcharges dans
  `overrides` et `overrideKeyframes`. Un composite contient à son tour ses valeurs et courbes.
  Toutes les valeurs de base sont conservées, y compris celles égales au défaut du jour.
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
`aboveOverlay` permet d'insérer le média parmi les calques de texte. Les presets référencent les
fichiers image par chemin. Pour les transporter, utiliser l'archive de projet.

## Sélection et édition

Sur ordinateur, les onglets Vidéo et Style partagent la sélection, la portée, la timeline, le
lecteur natif et l’inspecteur. Style ajoute les panneaux des catalogues et la bibliothèque. Le
bouton Composition du lecteur ouvre les réglages vidéo et l’anticollision. L’onglet Éléments de la
bibliothèque donne accès aux habillages indépendants. Le sélecteur de l’inspecteur ne contient que
les pistes de sous-titres.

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
génération et versionner les JPEG de `static/effects/`.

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
