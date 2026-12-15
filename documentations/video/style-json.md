# Styles vidéo : schéma JSON et ajout d’un nouveau style

Cette documentation décrit la source de vérité des styles vidéo de Quran Caption et les étapes à
suivre pour ajouter ou modifier un style sans casser l’éditeur, les anciens projets ou l’export.

## Fichiers concernés

- `static/styles/styles.json` contient les styles des sous-titres arabes et des traductions.
- `static/styles/globalStyles.json` contient les styles globaux de la vidéo et les éléments affichés
  à l’écran : overlay, nom de sourate, récitateur, conteneur d’ayah et numéro de verset.
- `static/styles/customText.json`, `customImage.json` et `compositeStyles.json` décrivent les styles
  des éléments personnalisés et composites. Ils n’utilisent pas encore la navigation par panneaux
  documentée ci-dessous.

`styles.json` et `globalStyles.json` sont la source de vérité pour :

- la définition et la valeur par défaut des styles ;
- leur catégorie technique ;
- les panneaux de l’éditeur et leur ordre ;
- les groupes visuels au sein d’une catégorie ;
- les styles affichés comme switchs dans les en-têtes ;
- le déplacement purement visuel d’un style vers une autre catégorie.

Ne recréez pas ces mappings dans un composant Svelte. L’éditeur doit dériver sa structure des
métadonnées `ui` des JSON.

### Résolution des valeurs

Les catalogues JSON permettent de partager les valeurs par défaut et les identifiants avec les
préréglages sans recopier la disposition dans les composants. Les contrôles existants exploitent les
types de `classes/styles/types.ts`. Un changement d'ordre des groupes ne modifie pas le montage.

À un temps absolu donné, `StyleOverrideService` lit la valeur de base et ses images clés, puis
applique la surcharge du clip si la cible l'autorise, puis ses images clés locales. Une valeur
locale fausse ou nulle au sens numérique reste une valeur explicite. Revenir à la valeur de base
retire la surcharge statique. Les styles globaux personnalisables par plan sont listés dans
`styleRuntime.ts`.

Le même module échantillonne les transitions de couleur et d'opacité. La visibilité animée est
convertie en opacité et les autres valeurs progressent par paliers. Le rendu fournit le temps et le
fondu du projet explicitement, même dans la fenêtre d'export. Les segments WBW et les styles de mots
sont résolus dans `src/lib/render/nativeCaptions.ts`. La conversion CSS et son diagnostic partagent
`src/lib/render/nativeCss.ts`.

## Structure d’une catégorie

```json
{
	"id": "shadow",
	"name": "Shadow Effects",
	"description": "Add shadow effects to text and containers",
	"icon": "filter_drama",
	"ui": {
		"panel": {
			"id": "appearance",
			"icon": "format_color_fill",
			"label": "background",
			"order": 2,
			"categoryOrder": 2
		},
		"headerStyle": "shadow-enable"
	},
	"styles": []
}
```

### `ui.panel`

| Champ                | Rôle                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------- |
| `id`                 | Identifiant stable du panneau. Les catégories partageant cet identifiant sont regroupées. |
| `icon`               | Nom d’une Material Icon affichée dans l’onglet du panneau.                                |
| `label`              | Clé de libellé. Elle est résolue dans `style`, puis dans `editor.styleName`.              |
| `order`              | Position du panneau dans la barre horizontale.                                            |
| `categoryOrder`      | Position de la catégorie à l’intérieur de ce panneau.                                     |
| `categoryNavigation` | Affiche les catégories du panneau dans une sous-navigation lorsqu’il vaut `true`.         |

Toutes les catégories d’un même panneau doivent déclarer les mêmes `id`, `icon`, `label`, `order` et
`categoryNavigation`. Leur `categoryOrder` doit être unique.

Une catégorie sans `ui.panel` n’apparaît pas dans la navigation standard de l’éditeur.

### `ui.groups`

Les groupes organisent les longues listes de contrôles sans créer de cartes supplémentaires :

```json
"groups": [
  {
    "id": "typography",
    "styleIds": ["font-family", "font-size", "font-weight"]
  },
  {
    "id": "colors",
    "styleIds": ["text-color", "verse-number-color", "opacity"]
  }
]
```

Les identifiants de groupes actuellement supportés sont :

- `basics`
- `typography`
- `colors`
- `spacing`
- `layout`
- `timing`
- `effects`
- `fade`
- `videoFrame`
- `advanced`
- `verseNumber`
- `decorations`
- `transitions`

Chaque identifiant correspond à une traduction `style.groupXxx` dans les six langues supportées. Un
nouvel identifiant de groupe exige donc l’ajout de sa traduction dans `en`, `fr`, `es`, `de`, `id`
et `zh`.

Dans une catégorie possédant des groupes, tout style local absent de `styleIds` est placé dans le
groupe de repli « Advanced ». Ce comportement évite de perdre un nouveau style, mais il ne doit pas
remplacer une décision explicite sur son emplacement.

### Déplacement visuel entre catégories

Un groupe peut référencer un style appartenant techniquement à une autre catégorie du même JSON.
C’est le cas de `opacity` : le style reste techniquement dans `effects`, mais il est référencé dans
le groupe `colors` de la catégorie `text`.

```json
{
	"id": "colors",
	"styleIds": ["text-color", "verse-number-color", "opacity"]
}
```

Cela modifie uniquement son emplacement dans l’éditeur. Sa catégorie technique, sa valeur et son
rendu restent inchangés.

Par défaut, référencer un style dans une autre catégorie le retire de sa catégorie technique. Un
groupe peut déclarer `"shared": true` pour conserver volontairement le contrôle dans sa catégorie
d'origine et l'afficher également dans la catégorie visuelle. Les deux contrôles modifient alors la
même instance de style. Réservez ce partage aux prérequis utiles dans plusieurs contextes et évitez
les duplications accidentelles. Pendant une recherche, seule l'occurrence de la catégorie d'origine
est affichée afin de ne pas répéter le même résultat.

### `ui.layerControl` et `ui.groups[].layerControl`

`ui.layerControl: true` ajoute le curseur d'ordre des calques à la catégorie. Dans une catégorie
regroupée, utilisez plutôt `layerControl: true` sur le groupe de positionnement concerné. Ce
contrôle utilise l'ordre partagé de `ProjectContent.overlayLayerOrder`, comme le menu contextuel de
l'aperçu, sans ajouter de valeur de style. L'ordre est également enregistré dans les métadonnées
`overlayLayerOrder` des presets. Les informations Z absentes sont complétées à l'ouverture d'un
projet ou à l'import d'un ancien preset : images personnalisées, nom de sourate, puis sous-titres
arabes et traduits. Un ordre déjà enregistré est conservé. Les identifiants des clips et des
traductions sont réaffectés lors de l'import d'un preset.

### `ui.headerStyle`

`headerStyle` place le switch principal à droite du titre de la catégorie et le retire de la liste :

```json
"ui": {
  "panel": {},
  "headerStyle": "outline-enable"
}
```

Le style référencé doit :

- exister dans la catégorie technique concernée ;
- avoir `valueType: "boolean"` ;
- réellement piloter l’utilité ou la visibilité des autres contrôles de la catégorie.

`headerStyle` est une information d’interface. Il ne crée pas à lui seul une dépendance de rendu. La
génération CSS reconnaît notamment certains toggles grâce à leur identifiant contenant `enable`.
Vérifiez toujours le comportement dans `VideoStyle.generateCSS()` et dans les règles de dépendances
de l’éditeur.

## Structure d’un style

Exemple numérique :

```json
{
	"id": "text-shadow",
	"name": "Text Shadow",
	"description": "Control the intensity of text shadow",
	"value": 2,
	"valueType": "number",
	"valueMin": 0,
	"valueMax": 20,
	"step": 1,
	"css": "text-shadow: 0 0 {value}px var(--text-shadow-color);",
	"tailwind": false,
	"icon": "blur_on"
}
```

Champs principaux :

| Champ                          | Rôle                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------- |
| `id`                           | Identifiant stable utilisé par les projets, le rendu, l’i18n et l’éditeur.      |
| `name` / `description`         | Valeurs anglaises de secours ; l’interface utilise les traductions.             |
| `value`                        | Valeur par défaut pour les nouveaux projets.                                    |
| `valueType`                    | Type de contrôle : `color`, `number`, `select`, `boolean`, `text`, `time`, etc. |
| `valueMin`, `valueMax`, `step` | Contraintes d’un contrôle numérique.                                            |
| `options`                      | Valeurs autorisées pour un `select`.                                            |
| `css`                          | Déclaration produite ; `{value}` est remplacé par la valeur effective.          |
| `tailwind` / `tailwindClass`   | Configuration Tailwind historique lorsque le style l’utilise.                   |
| `icon`                         | Material Icon du contrôle.                                                      |

## Ajout d’un nouveau style

### 1. Choisir la source et la catégorie technique

Ajoutez le style dans `styles.json` s’il appartient aux sous-titres, ou dans `globalStyles.json`
s’il appartient à la vidéo ou aux éléments globaux.

La catégorie technique détermine notamment le rendu CSS et le stockage. Ne déplacez pas un style
existant vers une autre catégorie uniquement pour modifier sa position visuelle : utilisez plutôt
`ui.groups`.

### 2. Choisir un identifiant stable

L’identifiant ne doit pas entrer en collision avec un autre style de la même cible. Un renommage
ultérieur modifie le contrat des projets et préréglages qui utilisent cet identifiant.

Ajoutez également l’identifiant à l’union appropriée dans `src/lib/classes/styles/styleNames.ts`,
puis à l’union globale `StyleName` si une nouvelle union est créée.

### 3. Définir le contrôle et le rendu

- Choisissez le bon `valueType`.
- Réutilisez le composant correspondant dans `components/projectEditor/tabs/styleEditor/controls`.
  Un nouveau `valueType` exige un composant dédié et son branchement minimal dans `Style.svelte`.
- Ajoutez les limites et le `step` pour un nombre.
- Ajoutez toutes les `options` pour un select.
- Vérifiez l’unité attendue par le rendu : pixels, millisecondes, ratio de `0` à `1`, etc.
- Définissez `css` ou le traitement TypeScript spécifique nécessaire.
- N’ajoutez pas un CSS générique si le style est consommé directement par le renderer ou
  l’exporteur.

### 4. Placer le contrôle dans l’éditeur

- Ajoutez son identifiant au `styleIds` du groupe approprié.
- Pour déplacer visuellement un style, référencez-le dans le groupe de la catégorie cible.
- Pour l'afficher aussi dans sa catégorie d'origine, ajoutez `"shared": true` au groupe cible.
- Pour un toggle pilotant toute la catégorie, utilisez `ui.headerStyle`.
- Si vous ajoutez une nouvelle catégorie, renseignez tous les champs de `ui.panel`.
- Si vous ajoutez un panneau, choisissez des `order` cohérents et une clé `label` traduisible.

### 5. Ajouter les traductions

Ajoutez les entrées de `editor.styleName` et `editor.styleDescription` dans les fichiers
`namesText.ts` et `descriptionsText.ts` ou leurs équivalents vidéo sous
`src/lib/i18n/{en,ar,fr,id}/editor/styles/`. Vérifiez les alias de `styleMapper.ts`.

N’affichez jamais directement `name` ou `description` dans un composant. Utilisez `LL`,
`getStyleName()` et `getStyleDescription()`.

Ne lancez pas manuellement la génération des types i18n : le hook pre-commit s’en charge.

### 6. Déclarer les dépendances

Le composant `StyleEditorSettings.svelte` résout la sélection et exclut les contrôles impossibles
avec `isStyleUnsupported()`. La fonction `isStyleInactive()` dans
`components/projectEditor/tabs/styleEditor/styleDependencies.ts` reçoit les valeurs de cette
sélection et applique les prérequis. Une sélection mixte garde accessibles les contrôles utiles à au
moins un clip.

Lorsqu’un style enfant dépend d’un toggle ou d’un mode, ajoutez la règle correspondante. En mode
recherche, le contrôle peut rester visible mais doit être désactivé si son prérequis est inactif.

### 7. Préserver l’undo/redo

Une modification de valeur doit continuer à passer par `Style.svelte` ou être encapsulée avec
`ProjectHistoryManager`. Ne modifiez pas directement l’état d’un projet depuis un nouveau contrôle
sans historique.

### 8. Vérifier le contrat de sauvegarde

Pour un simple ajout :

- `ensureStylesSchemaUpToDate()` ajoute le style manquant aux projets V4 incomplets ;
- les valeurs existantes ne sont pas écrasées ;
- les listes `options` des selects peuvent être rafraîchies ;
- les déclarations `css` des styles et composites sont réactualisées depuis le catalogue sans
  modifier les valeurs, overrides ou images clés enregistrés ;
- aucune migration dédiée n’est normalement nécessaire.

Prévoir une évolution explicite du format V4 et des contrats de préréglages pour :

- renommer ou supprimer un identifiant existant ;
- déplacer réellement un style vers une autre catégorie technique ;
- convertir le type ou la forme d’une valeur ;
- transformer une ancienne valeur dont le sens a changé ;
- nettoyer un ancien champ persistant.

Les métadonnées `ui` ne sont pas enregistrées dans les projets. Elles sont non énumérables et sont
réhydratées depuis les JSON par `videoStyle.hydrateStyleEditorUiMetadata()` dans `loadEditorProject`
avant l’affichage d’un projet existant. L’historique conserve les objets touchés et leurs
métadonnées.

Pour les préréglages, `components/projectEditor/tabs/styleEditor/presets/actions/importActions.ts`
traite les fichiers et les confirmations dans l'onglet Styles.
`services/styles/StylePresetApplicationService.ts` applique les choix au document fourni dans une
transaction commune à l'éditeur et aux lots. La navigation vers une catégorie utilise
`editor/styles/styleNavigation.ts`.

Changer uniquement `ui.panel`, `ui.groups` ou `ui.headerStyle` ne nécessite donc aucune migration
persistante.

### Contour et halos du texte

Le catalogue transmet la couleur et l'épaisseur avec `-webkit-text-stroke`. Dans
`NativeTextEffects.svelte`, `RoundedTextOutline.ts` mesure les lignes HTML et dessine leur contour
en SVG avec des jointures arrondies : cela élimine les pointes du tracé HTML aux grandes épaisseurs.
Le remplissage HTML reste au-dessus, avec ses polices et sa mise en page d'origine, pour conserver
les traits fins des glyphes QPC. La largeur du tracé vaut deux fois `text-outline`, afin que le
contour extérieur conserve la largeur choisie. L'échelle des anciens sous-titres est conservée : une
valeur de 5 produit toujours un contour extérieur de 5 px (tracé SVG de 10 px, dont la moitié
intérieure est recouverte par le remplissage). La limite des sous-titres passe de 10 à 20 px et est
réactualisée à l'ouverture des anciens projets, sans modifier leurs valeurs, overrides ou images
clés.

Les halos et l'ombre portée définissent chacun leur variable (`--text-glow-shadow`,
`--text-neon-shadow`, `--text-drop-shadow`). Ils partagent une même liste `text-shadow`, également
recomposée par les halos inline et WBW via `TextEffects.ts`. N'ajoutez pas un `text-shadow` isolé
pour un nouvel effet, sinon il masquera les autres. Le glow ne modifie ni `filter` ni la couleur du
remplissage. Les filtres de flou, luminosité et contraste restent indépendants.

WebKit ne peint pas les ombres du texte lorsque `paint-order` place le tracé avant le remplissage.
`NativeTextEffects.svelte` sépare donc les fonds et halos du premier calque du tracé et remplissage
du second calque. Cela conserve aussi la couleur du contour lorsqu'un halo est activé. Ces règles
concernent l'éditeur Svelte. Dans la vidéo V4, vérifier aussi la conversion des propriétés dans
`nativeCaptions.ts` et [les masques de texte natifs](system-font-export.md) dans `text.rs`. L'export
macOS partage ce rendu avec les autres plateformes.

## Vérifications avant de terminer

- Les deux JSON sont syntaxiquement valides.
- Chaque catégorie standard possède un `ui.panel` complet.
- Les définitions d’un même panneau sont identiques.
- Chaque `categoryOrder` est unique dans son panneau.
- Chaque `styleIds` référence un style existant dans le même fichier JSON.
- Chaque `headerStyle` référence un booléen de sa propre catégorie.
- Les styles partagés entre plusieurs catégories utilisent explicitement `shared: true`.
- Le nom et la description existent dans toutes les langues.
- Le type TypeScript de l’identifiant a été mis à jour.
- Les dépendances et le rendu CSS/export ont été vérifiés.
- Les modifications de valeur supportent toujours l’undo/redo.
- Les identifiants des préréglages restent compatibles. Les fichiers V3 restent isolés.
- `git diff --check` ne signale aucune erreur.

## Erreurs fréquentes

- Ajouter le style au JSON sans l’ajouter à `StyleName`.
- Oublier les traductions ou n’en modifier qu’une seule.
- Changer `value` en pensant modifier les anciens projets : cette valeur est principalement un
  défaut pour les nouveaux styles/projets.
- Déplacer physiquement un style entre catégories pour un besoin uniquement visuel.
- Déclarer le même style dans plusieurs groupes visuels sans `shared: true` explicite.
- Utiliser `headerStyle` avec un style non booléen.
- Oublier la règle de dépendance qui masque les sous-réglages inutiles.
- Ajouter une catégorie sans `ui.panel`, puis chercher pourquoi elle n’apparaît pas.
- Coder un nouveau mapping de panneaux ou de groupes dans Svelte au lieu de modifier le JSON.
