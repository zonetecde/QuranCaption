# Édition de la parole dans Quran Caption V4

## Couverture de Minbar Caption

| Parcours               | Comportement repris                                                                                                                                                              | Implémentation V4                                                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Saisie                 | Marquer un début, créer jusqu'au curseur ou dans une plage vide, modifier ou supprimer un sous-titre, valider une coupe en deux temps                                            | `components/projectEditor/tabs/speechSubtitles/TranscriptComposer.svelte`, `SpeechTrack`, `SubtitleActions`                           |
| Contenu mixte          | Zones libres de part et d'autre des blocs, citations, choix d'une sourate et d'une plage de mots, conversion en texte libre, retrait d'un bloc, choix de la taille de saisie     | `StructuredTranscriptEditor.svelte`, `QuranPassageSelector.svelte`, `TranscriptAnchorBlock.svelte`                                    |
| Bande de transcription | Lire les mots dans l'ordre, réutiliser une sélection par clic ou glissement, conserver les mots bruts supprimés de la piste, suivre la lecture                                   | `TranscriptBand.svelte`, `TranscriptBandService`, `SpeechTrack.rawTranscription`                                                      |
| Vérification           | Filtrer par longueur, parcourir les passages signalés, ajuster la vitesse et les bornes, caler les mots manuellement                                                             | `SubtitlesEditorSettings.svelte`, `SegmentsToReview.svelte`, `WbwHelper`                                                              |
| Montage                | Coupe exacte ou alignée, copie du texte, déplacement d'une frontière avec transfert de mots, fusion visuelle du texte et des traductions, fusion définitive, annulation          | `SubtitleVisualMergeTrack`, `SpeechTrack`, `services/subtitles/transcript.ts`                                                         |
| Navigation             | Raccourcis de saisie et de transport, recherche textuelle, accès aux segments voisins, menus de piste et édition rapide du texte, des traductions, des styles et des horodatages | `ProjectSearchOverlay.svelte`, `timelineActions.ts`, `QuickTimelineEditorOverlay.svelte`                                              |
| Assistants             | Accès à la transcription, la correction, la réorganisation et la détection des références                                                                                        | [Assistants de discours](minbar-ai.md)                                                                                                |
| Petits écrans          | Volets de réglages et de prévisualisation, validation tactile, accès direct au début de saisie et au calage, retour Android et maintien du brouillon à la rotation               | `components/projectEditor/tabs/speechSubtitles/SubtitlesEditor.svelte`, `SubtitlesWorkspace.svelte`, contrôles communs de la timeline |

## Modèle et intégrité des modifications

La piste contient les `SpeechClip`. Le début d'un sous-titre est inclus et sa fin est exclue. Les
portions sans sous-titre restent des intervalles vides, y compris au début et à la fin. Le raccourci
S marque un début de saisie au curseur. E ouvre le sous-titre ou la plage vide sous le curseur.
Effacer un sous-titre conserve les positions voisines. La réorganisation déduit les pauses entre
sous-titres pour sa requête d'analyse.

Un `speech-segment` stocke des portions `SpeechPart` ordonnées. Un texte et une citation contiennent
leur texte littéral. Un passage contient `surah`, `verse` et deux bornes de mots inclusives, toutes
deux nulles pour un verset complet. Les accolades et les nombres séparés par des deux-points n'ont
aucune fonction de saisie.

Une nouvelle occurrence reçoit un UUID. Une édition ou un déplacement conserve cet identifiant. La
copie vers un autre clip en reçoit un nouveau. La suppression retire uniquement les données de la
portion ciblée. Les zones de texte vides sont conservées car une autre langue peut y insérer une
phrase. Deux zones devenues voisines restent indépendantes.

| Donnée                                      | Emplacement                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------- |
| Texte ou référence source et styles locaux  | `parts` et `inlineStyleRuns` sur chaque portion                               |
| Texte traduit libre ou cité                 | `SpeechTranslation.parts[id].text` pour une portion `text` ou `citation`      |
| Sélection officielle et remplacement manuel | `SpeechTranslation.parts[id].selection` pour une portion `quran`              |
| Styles traduits et associations mot à mot   | `inlineStyleRuns` et `wbwRanges` sur la portion traduite, avec indices locaux |

Le codec refuse les identifiants dupliqués, les liens orphelins et les traductions incompatibles
avec leur portion. La récitation conserve son modèle de verset et son alignement dédié.

Les commandes de coupe et de transfert préparent les éventuels chargements de versets en dehors de
la transaction. Avant d'appliquer le résultat, elles vérifient la session, la révision et les clips
concernés. Une correction indépendante, un changement de projet ou une annulation invalide le
résultat en attente. L'ouverture du sélecteur de verset ne sauvegarde aucune référence provisoire.

Une conversion conserve le calage si les mots affichés restent identiques après normalisation
Unicode NFC. Une suppression de portions complètes conserve les mesures des occurrences restantes
lorsque leurs bornes sont connues. Le premier et le dernier mot couvrent les nouvelles marges. Une
chronologie ambiguë, par exemple après permutation de deux occurrences identiques, exige un
recalage. Les styles et les liens de traduction des portions intactes restent disponibles.

## Cas à relire

- À la coupe, les portions intactes gardent leur identité. Le fragment gauche garde l'identifiant
  d'origine et le droit en reçoit un nouveau. Une fusion définitive conserve les deux identités.
  Annuler et rétablir restituent les mêmes identifiants et les mêmes choix de traduction.
- Les correspondances mot à mot permettent de répartir une traduction. À défaut, le texte libre ou
  saisi manuellement est réparti au prorata et doit être relu. Pour une édition coranique officielle
  sans frontière fiable, les deux fragments gardent la sélection à ajuster dans l'éditeur. Modifier
  les bornes d'un même verset conserve le remplacement manuel. Remplacer le verset enlève la
  sélection et la traduction devenues inapplicables.
- En l'absence de frontière utilisable, une coupe conserve deux copies du texte pour correction
  manuelle. Si une frontière connue ne permet pas de reconstruire les références, la coupe est
  refusée. La fusion définitive conserve l'identifiant du premier clip.
- Les mots estimés de la bande permettent la sélection d'un passage sans calage. Ils ne constituent
  pas des mesures de transcription.

## Vérification ciblée

`SpeechParts.spec.ts`, `SpeechTrack.spec.ts` et `TranscriptBandService.spec.ts` couvrent le modèle,
les références répétées, les traductions, les styles, les horodatages et l'historique.
`TranscriptComposer.svelte.spec.ts` exerce le compositeur et les volets dans Chromium aux largeurs
390 et 1280 pixels, avec une rotation intermédiaire. Les tests de ce composant isolent le lecteur
vidéo et la timeline. Ils emploient un corpus local de test et n'appellent aucun fournisseur
externe.
