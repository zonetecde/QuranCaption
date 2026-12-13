# Interface de Quran Caption V4

La référence visuelle est **Dark & Blue**, le thème par défaut de Quran Caption V3. Les valeurs ci-dessous viennent de la V3 3.8.82 (`57963379`). Les écrans, la disposition des outils et les commandes suivent la V4. Dans Video Editor, par exemple, les sources et la bibliothèque visuelle restent à droite du moniteur.

## Partir du composant correspondant

Le dépôt V3 est normalement disponible dans `../qc-v3/qurancaption`. Lire d’abord `src/app.css`, puis le composant Svelte qui implémente le contrôle. Les styles locaux et les classes Tailwind peuvent préciser la règle générale. Ainsi le curseur de lecture fait 10 px, même si les curseurs ordinaires font 16 px. Les captures de la [documentation de Quran Caption](https://qurancaption.com/documentation) donnent le contexte d’ensemble.

| Surface V4 | Référence dans `src/lib/components/` de la V3 | Point d’entrée Qt |
|---|---|---|
| Barre de titre, accueil, recherche, filtre de statut et création | `TitleBar.svelte`, `home/Home.svelte`, `home/ProjectDetailCard.svelte`, `home/modals/CreateProjectModal.svelte` | `qml/app/WindowChromeContent.qml`, `ProjectLibrary.qml`, `ProjectCreationDialog.qml` |
| Onglets, moniteur, médias du projet et propriétés | `projectEditor/Navigator.svelte`, `projectEditor/videoPreview/VideoPreviewControlsBar.svelte`, `projectEditor/tabs/videoEditor/assetsManager/ProjectAssetSection.svelte` | `qml/editor/EditorWorkspaceTabs.qml`, `monitor/MonitorTransport.qml`, `MediaBin.qml`, `ProjectInspector.qml` |
| Sources visuelles, filtres, fiche, récitations et import par lien | `projectEditor/tabs/videoEditor/assetsManager/` — `StockMediaCard.svelte`, `StockMediaLibrary.svelte`, `DownloadFromQuranSourceSection.svelte`, `DownloadFromYouTubeSection.svelte` | `qml/media/MediaSourceWorkspace.qml`, `VisualLibraryPanel.qml`, `RecitationPanel.qml`, `LinkImportPanel.qml` |
| Timeline, règles, pistes, clips, marqueurs et menus | `projectEditor/timeline/Timeline.svelte`, `timeline/track/` sous `projectEditor/` | `qml/timeline/TimelineView.qml`, `TimelineRuler.qml`, `clips/ClipVisual.qml`, `navigation/` |
| Édition manuelle, formules, transcription, passage coranique et révision | `projectEditor/tabs/subtitlesEditor/` — `WordsSelector.svelte`, `VersePicker.svelte`, `SubtitlesEditorSettings.svelte`, `SegmentsToReview.svelte` | `qml/subtitles/SubtitleEditorPanel.qml`, `recitation/`, `transcript/`, `SubtitleReviewPanel.qml` |
| Alignement, fournisseur, jeton, choix du modèle et résultat | `projectEditor/tabs/subtitlesEditor/modal/autoSegmentation/` — `steps/StepVersion.svelte`, `steps/StepSettings.svelte`, `ResultPanel.svelte` | `qml/segmentation/SegmentationPanel.qml` et ses composants |
| Traductions, édition par langue et doublons | `projectEditor/tabs/translationsEditor/workspace/` — `Workspace.svelte`, `ArabicText.svelte`, `translation/Translation.svelte` | `qml/subtitles/TranslationWorkspace.qml`, `SubtitleTranslationDialog.qml` |
| Export vidéo, sous-titres et chapitres | `projectEditor/tabs/export/ExportSettings.svelte`, `ExportVideo.svelte`, `ExportSubtitles.svelte` | `qml/export/`, `qml/subtitles/SubtitleFileDialog.qml` |
| Préférences, intégrations, support et raccourcis | `settings/Settings.svelte`, `StockMediaSettings.svelte`, `HuggingFaceAccountSettings.svelte` | `qml/media/MediaPreferences.qml`, `PreferencesIntegrations.qml`, `PreferencesSupport.qml` |

## Couleurs et hiérarchie

Prendre les couleurs dans `qml/components/AppTheme.qml`. `qml/Main.qml` les propage aux contrôles et aux fenêtres superposées via la palette Qt.

| Rôle | Valeur V3 | Usage |
|---|---|---|
| Fond principal | `#0d1117` | Fenêtre, fond en retrait, aperçu sans média |
| Panneau | `#161b22` | Barre de titre, panneau, carte de projet, champ texte et bouton secondaire |
| Surface accentuée | `#21262d` | Survol, champ de sélection, groupe interne |
| Trait | `#30363d` | Bordure de 1 px et séparateur |
| Texte | `#ffffff`, `#c9d1d9`, `#8b949e` | Titre ou valeur active, libellé secondaire, métadonnées |
| Indication de saisie | `#656a6e` | Placeholder |
| Action et focus | `#58a6ff` | Action principale avec texte noir, contour de focus, icône ou soulignement actif |
| Succès et erreur | `#3fb950`, `#f85149` | Confirmation, échec et action destructive. Associer une icône ou un texte au signal coloré |
| Plage de mots | `#22272d` | Sélection continue autour des mots, avec les extrémités visuellement identifiables |

Le bleu opaque est réservé aux commandes prioritaires. Une carte choisie garde son fond sombre et reçoit un contour bleu. La timeline a ses propres couleurs. Mélanger au fond de piste le violet audio `#8b5cf6` à 40 %, le vert vidéo `#3d7c59` à 60 % et le bleu des sous-titres à 40 %. Les contours emploient respectivement 70 %, 80 % et 70 %. Le curseur de lecture est rouge. Les avertissements de révision conservent leurs couleurs distinctes.

## Texte, icônes et dimensions

- Utiliser **Inter** pour l’interface, **IBM Plex Mono** pour les minutages et la police du texte coranique transmise par le lecteur pour les fragments arabes. Les intitulés de boutons et les noms de langue restent en Inter. Les ressources d’interface sont embarquées dans `assets/ui/`.
- Employer Material Icons pleines pour les onglets comme dans `Navigator.svelte` et Material Icons Outlined pour les outils et menus. Les polices de `material-icons` 1.13.14 sont décompressées en TTF et OTF pour DirectWrite sous Windows. Un pictogramme de commande mesure généralement 16 à 24 px. Donner à une commande uniquement graphique un nom accessible traduit. Masquer les glyphes décoratifs aux lecteurs d’écran.
- Corps de formulaire 14 px, métadonnées 12 px, onglets 12–13 px médium, titre de panneau 14–20 px demi-gras, titre de dialogue 20–24 px. L’accueil passe à 36 px gras sur grand écran. Les crédits et durées des vignettes de stock descendent à 10 px comme en V3.
- Mesurer en pixels logiques Qt. Utiliser 4 ou 8 px entre éléments liés, 12 à 16 px à l’intérieur des cartes et 24 à 32 px pour les grands groupes. Rayon de 6 px pour un bouton ou un menu, 8 px pour un champ, 12 px pour une carte. Les panneaux de montage sont rectangulaires. La création utilise un en-tête plus généreux et une largeur maximale de 700 px.

## Contrôles et états

| Besoin | Composant V4 | Rendu attendu |
|---|---|---|
| Action ou outil | `AppButton`, `AppToolButton`, `ProjectPrimaryButton` | Secondaire sombre, survol en relief avec bord bleu, focus clavier visible. Action principale bleue, texte noir. Une commande désactivée reste lisible et ne réagit pas au clic |
| Saisie ou choix | `AppTextField`, `AppTextArea`, `AppComboBox`, `AppSpinBox`, `SearchPicker`, `AppCheckBox` | Champ bordé, saisie sélectionnée teintée de bleu, liste de choix avec ligne courante identifiable. Garder saisie, tabulation, flèches, validation et Échap |
| Onglet | `EditorWorkspaceTabs` | Barre de 44 px sur bureau, texte et trait inférieur de 2 px bleus pour l’onglet actif. Garder les zones de clic de la V4, y compris les onglets mobiles en bas |
| Menu | `EditorMenu.Command` | Surface secondaire, rayon 6 px, 6 × 8 px de marge interne, rangée de 32 px sur bureau ou 48 px sur écran tactile. Icône à gauche, raccourci aligné à droite. Utiliser `destructive` pour la suppression |
| Dialogue et retour d’état | `AppDialog`, `Toast`, `InfoButton`, `AppProgressBar` | Titre et contenu distincts, fond assombri en mode modal. Une aide s’ouvre aussi au clavier. Une progression indéterminée reste animée. Les erreurs restent lisibles au-dessus des dialogues |

À l’accueil, les onze paysages de `static/thumbnails/` de la V3 sont embarqués dans `assets/ui/thumbnails/`. Chaque projet reçoit une image stable à partir de son identifiant. La couverture de 160 px porte un dégradé noir de 10 à 75 % pour garder la durée et le type lisibles. Le titre reste bleu et le statut associe une pastille à son libellé.

La création est un exemple de transposition. Les trois cartes d’orientation affichent les formats effectivement acceptés par la V4. Dans l’éditeur, une nouvelle source d’import reprend le sélecteur d’en-tête du panneau de droite, les champs partagés et les états de transfert existants. Pour les fichiers du système, utiliser `QtQuick.Dialogs.FileDialog`, comme la V3 qui délègue le choix à l’OS.

## Vérification d’un changement visuel

Ouvrir l’interface depuis son entrée utilisateur. Comparer à taille et facteur d’échelle identiques le repos, le survol, le focus clavier, la sélection, la désactivation et les états de chargement, de vide ou d’erreur concernés. Sur une fenêtre étroite, contrôler aussi le retour à la ligne, le défilement, l’ordre de tabulation, le maintien des actions visibles et les cibles tactiles de 44–48 px. Pour une nouvelle vue, mesurer le composant V3 le plus proche puis vérifier sa capture avec une donnée représentative.

Le binaire **Debug** existant accepte `QURANCAPTION_QML_DIR` pointant sur `qml/` pour la prévisualisation locale. Les tests de parcours sous `tests/qml/` s’exécutent avec `qmltestrunner`, le style `Basic` et le catalogue anglais de la V4. Les tests de géométrie et d’interaction complètent l’inspection des pixels.
