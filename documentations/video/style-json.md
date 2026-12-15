# Styles et composition du texte

Les catalogues TypeScript de `src/lib/classes/styles/definitions/` décrivent les valeurs initiales,
les bornes, les options et les métadonnées des panneaux. Les projets et les presets enregistrent
toujours leurs données en JSON.

| Module                            | Cibles                                                                |
| --------------------------------- | --------------------------------------------------------------------- |
| `styles.ts`                       | Sous-titres de récitation, discours et traductions                    |
| `globalStyles.ts`                 | Composition, anticollision, habillage, numérotation et superpositions |
| `customText.ts`, `customImage.ts` | Éléments individuels de la timeline                                   |
| `compositeStyles.ts`              | Apparence et transformations des textes imbriqués                     |
| `../textProperties.ts`            | Propriétés de composition partagées avec l’inspecteur                 |

## Du catalogue au projet

- `definitions/types.ts` vérifie les valeurs selon le type de contrôle. `StyleName` est déduit des
  identifiants des catalogues.
- `StyleDefinitionCatalog` fournit des copies indépendantes. `VideoStyleFactory` crée les instances
  et applique les réglages propres au projet et à sa disposition.
- `VideoStyleSchemaService` complète les valeurs absentes. Une hauteur positive existante active
  l’ajustement. Pour les sous-titres, chaque nouveau fondu reprend la moitié de l’ancienne durée
  totale. Les transitions des images clés et le mot à mot conservent leur minutage.
- `StylesData` résout la valeur d’une propriété pour une cible, un clip et un instant. Les
  surcharges et les images clés locales sont indexées par clip. Le preset reste indépendant de la
  visibilité des contrôles dans l’interface.

## Sélection et édition

Sur ordinateur, l’inspecteur du montage regroupe transformation, disposition et fondus. L’éditeur de
styles conserve l’apparence, les options coraniques, le mot à mot, les effets, l’anticollision et
les presets.

`editor/selection/textSelection.svelte.ts` associe la cible de prévisualisation à la sélection de la
timeline. La portée est propre au projet ouvert et commence en mode global. Une traduction est
identifiée par son édition. Le discours utilise la cible source `arabic` pour la disposition du
paragraphe, avec ses styles de citations et de passages coraniques. Les groupes fusionnés sont
résolus pour la cible sélectionnée.

L’inspecteur et les gestes passent par `StyleMutationService` et l’historique de session. Un
déplacement applique le même delta à chaque clip, en conservant les différences locales. La
réinitialisation locale retire les valeurs et les images clés des seuls clips concernés.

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
