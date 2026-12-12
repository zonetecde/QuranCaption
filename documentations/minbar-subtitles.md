# Édition de la parole dans Quran Caption V4

## Couverture de Minbar Caption

| Parcours               | Comportement repris                                                                                                                                                              | Implémentation V4                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Saisie                 | Créer jusqu'au curseur, modifier depuis la piste ou la liste, ajouter et convertir des silences, valider une coupe en deux temps                                                 | `speechSubtitles/TranscriptComposer.svelte`, `SpeechTrack`, `SubtitleActions`                           |
| Contenu mixte          | Zones libres de part et d'autre des blocs, citations, choix d'une sourate et d'une plage de mots, conversion en texte libre, retrait d'un bloc, choix de la taille de saisie     | `StructuredTranscriptEditor.svelte`, `QuranPassageSelector.svelte`, `TranscriptAnchorBlock.svelte`      |
| Bande de transcription | Lire les mots dans l'ordre, réutiliser une sélection par clic ou glissement, conserver les mots bruts supprimés de la piste, suivre la lecture                                   | `TranscriptBand.svelte`, `TranscriptBandService`, `SpeechTrack.rawTranscription`                        |
| Vérification           | Filtrer par longueur, parcourir les passages signalés, ajuster la vitesse et les bornes, caler les mots manuellement                                                             | `SubtitlesEditorSettings.svelte`, `SegmentsToReview.svelte`, `WbwHelper`                                |
| Montage                | Coupe exacte ou alignée, copie du texte, déplacement d'une frontière avec transfert de mots, fusion visuelle du texte et des traductions, fusion définitive, annulation          | `SubtitleVisualMergeTrack`, `SpeechTrack`, `subtitleEditing/transcript.ts`                              |
| Navigation             | Raccourcis de saisie et de transport, recherche textuelle, accès aux segments voisins, menus de piste et édition rapide du texte, des traductions, des styles et des horodatages | `ProjectSearchOverlay.svelte`, `timelineActions.ts`, `QuickTimelineEditorOverlay.svelte`                |
| Assistants             | Accès à la transcription, la correction, la réorganisation et la détection des références                                                                                        | [Assistants de discours](minbar-ai.md)                                                                  |
| Petits écrans          | Volets de réglages et de prévisualisation, validation tactile, accès direct aux conversions et au calage, retour Android et maintien du brouillon à la rotation                  | `speechSubtitles/SubtitlesEditor.svelte`, `SubtitlesWorkspace.svelte`, contrôles communs de la timeline |

## Modèle et intégrité des modifications

La piste de parole contient des `SpeechClip` et des silences. Un même segment peut contenir
`Introduction {{citation}} puis {{2:255:3-6}} et {{1:1}}`. Chaque occurrence a sa place dans le
brouillon structuré. Deux occurrences du même verset peuvent avoir des plages de traduction
différentes. Le document V4 utilise le discriminant `speech-segment`. Le projet de récitation
conserve ses clips de versets, son sélecteur de mots et son alignement dédié.

Les commandes de coupe et de transfert préparent les éventuels chargements de versets en dehors de
la transaction. Avant d'appliquer le résultat, elles vérifient la session, la révision et les clips
concernés. Une correction indépendante, un changement de projet ou une annulation invalide le
résultat en attente. L'ouverture du sélecteur de verset ne sauvegarde aucune référence provisoire.

Un changement de balisage conserve le calage si chaque mot affiché reste identique après
normalisation Unicode NFC. Pour cette comparaison, les références sont résolues dans le corpus déjà
chargé. Une référence non chargée ne peut correspondre qu'à la même référence. Une modification du
texte prononcé invalide les horodatages du segment. La bande et le calage manuel permettent de les
rétablir.

## Cas à relire

- Une coupe à l'intérieur d'une zone traduite répartit les unités de traduction au prorata des mots
  source. Les traductions redécoupées sont marquées à relire. Pour une coupe dans un verset, chacune
  des deux parties conserve les réglages de la traduction initiale. L'éditeur de traduction permet
  d'ajuster les deux plages sans déduire une correspondance religieuse à partir du nombre de mots.
- En l'absence de frontière utilisable, une coupe conserve deux copies du texte pour correction
  manuelle. Si une frontière connue ne permet pas de reconstruire les références, la coupe est
  refusée. La fusion définitive conserve l'identifiant et l'image du premier clip.
- Les mots estimés de la bande permettent la sélection d'un passage sans calage. Ils ne constituent
  pas des mesures de transcription.

## Vérification ciblée

`SpeechTrack.spec.ts` et `TranscriptBandService.spec.ts` couvrent le modèle, les références
répétées, les traductions, les styles, les horodatages et l'historique.
`TranscriptComposer.svelte.spec.ts` exerce le compositeur et les volets dans Chromium aux largeurs
390 et 1280 pixels, avec une rotation intermédiaire. Les tests de ce composant isolent le lecteur
vidéo et la timeline. Ils emploient un corpus local de test et n'appellent aucun fournisseur
externe.
