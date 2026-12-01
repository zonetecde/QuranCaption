# Organisation du travail et décisions de navigation

Proposition pour revue. D désigne fbc2e77f, A e5326d6a, M ffa8654d. Le code V3 de main n’a pas
changé entre D et la tête locale add72fa5 dans src et src-tauri. Sur M,
.github/workflows/build-android.yml, étape « Checkout mobile branch », récupère mobile-qc. Cette
procédure ne qualifie pas les écrans de transcription Minbar sur téléphone. Les adaptations mobiles
ci-dessous sont des décisions V4 à éprouver.

## Navigation logique

```mermaid
flowchart TD
  Accueil[Projets et lots] --> Nouveau[Choisir le parcours initial]
  Nouveau -->|Récitation| Corpus[Sous-titres • sélectionner les mots]
  Nouveau -->|Vidéo à sous-titrer| Parole[Sous-titres • saisir une phrase]
  Accueil -->|Reprendre| Montage
  Montage --> ProjetEditable[Projet • Exporter le projet]
  ProjetEditable --> Sans[Projet sans médias]
  ProjetEditable --> Avec[Projet avec médias]
  Corpus <--> Montage[Montage • chutier, moniteur et timeline]
  Parole <--> Montage
  Montage <--> Traductions[Traductions • édition et extraits]
  Traductions <--> Revue[Revue des propositions]
  Parole <--> Revue
  Corpus <--> Revue
  Montage --> Livraison[Livrer • vidéo finale et fichiers de diffusion]
  Livraison --> Taches[Tâches et résultats]
  Revue --> Taches
```

Le projet, le curseur, la sélection par ID, les commandes clavier et le moniteur sont communs. Un
espace change la liste et les contrôles présentés. Changer d’espace conserve le projet ouvert et les
propositions non encore appliquées dans la session. Retour depuis une tâche restaure l’édition, le
filtre et le clip d’origine s’il existe encore.

| Capacité et contexte          | Entrée desktop                                                                                                                                                                                                                                                             | Entrée mobile et portée                                                                                                                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PR01–PR16, I01, lots          | Accueil pour créer/classer ; menu Projet pour sauvegarder, exporter le projet avec ou sans médias, importer une copie. Espace Lots pour CSV et suivi par projet. Compte, clés, langues, modèles, mises à jour dans Préférences.                                            | Accueil pour choisir le projet ou le lot. Menu projet pour échanges, réglages globaux depuis le menu de l’application. Modalité réservée au sélecteur système, au choix de parcours et aux opérations à confirmer. |
| ME01–ME06, TL02, TL11         | Chutier pour importer, chercher un stock ou une récitation et relier une source. Inspecteur du clip pour trim, vitesse, gain, effets. Distinguer « retirer du montage » et « retirer du chutier et de ses occurrences ».                                                   | Médias ouvre la bibliothèque, toucher une ressource propose « insérer au curseur ». Toucher son occurrence ouvre la feuille du clip ; source et occurrence ont deux libellés distincts.                            |
| MO01–02, TL01–10              | Transport et recherche toujours accessibles. Couper, déplacer, aimanter et annuler sont des actions directes. Hifz, décalage global et recadrage par versets passent par le menu Montage, avec résumé des pistes affectées.                                                | Transport persistant ; appui long pour actions, pincement pour zoom, saisie numérique pour bornes. Menu Outils pour opérations multi-pistes.                                                                       |
| CO01–13, MB01–04              | Espace Sous-titres : écouter, saisir et corriger en ligne ; inspecteur des mots au clic sur une āya. Commandes « scinder au temps », « transférer des mots », « fusionner à l’affichage » explicitent trois effets distincts. Générer/réaligner depuis la sélection audio. | Liste synchronisée avec la timeline, feuille Texte ou Mots selon la ligne. Le bouton Ajouter offre toujours libre/āya. Sur texte libre, isoler le passage puis rattacher ; annuler restaure la phrase originale.   |
| TR01–10, MB05                 | Traductions pour ajouter une édition, comparer les fragments voisins, éditer les unités, importer TXT/SRT ou demander une proposition. Le menu d’un verset y mène directement sur la bonne édition.                                                                        | Choix de langue dans l’en-tête du même espace ; afficher source et extrait ensemble, autres éditions à la demande. Les commandes de revue restent accessibles depuis la ligne.                                     |
| ST01–10                       | Inspecteur Aspect pour cible sélectionnée, sélecteur de portée « clip / édition / projet ». Style inline sur la sélection de mots. Bibliothèque de presets depuis Aspect ; commandes de calques dans moniteur et timeline.                                                 | Feuille Aspect, choix de portée avant modification globale. Ordre des calques en liste déplaçable avec boutons monter/descendre.                                                                                   |
| EX01–13                       | Livrer regroupe vidéo, alpha, texte, chapitres, images et données de segmentation. File commune pour progression et résultats, publier/partager depuis le résultat. Options incompatibles expliquées par capacités du périphérique.                                        | Exporter ouvre le résumé de la plage et du format ; réglages avancés en feuille, puis destination système. Revenir au projet pendant le traitement.                                                                |
| Signe-page et réflexion, PR15 | Menu de la référence pour signet, résultat d’export pour note privée/publication. Disponibles avec contexte et compte adéquats.                                                                                                                                            | Même action dans la feuille d’āya ou de résultat, authentification au besoin.                                                                                                                                      |

## Un atelier de texte, deux autorités sur la source

Une ligne possède une durée, un contenu, une langue, un sens de paragraphe, des annotations et des
cibles de style. Une occurrence libre accepte clavier, composition IME, collage et correction. Dans
une āya, sélectionner les mots dans l’ordre logique, changer lecture ou référence ; proposer «
convertir en texte libre » avec aperçu de la perte de lien. Une citation non coranique reste une
annotation libre. Une traduction publiée garde l’édition et sa plage ; une reformulation est une
variante libre explicitement attribuée. Le champ libre conserve le focus jusqu’à validation, Échap
abandonne la saisie locale. Un collage de texte remplace la sélection dans une transaction.

Le mot aligné est une unité linguistique avec temps, le glyphe est une forme de la police. Une
ligature ou un signe diacritique ne crée pas une nouvelle unité. Clic et surbrillance passent de la
position visuelle au groupe façonné puis à l’unité logique ; à cheval sur deux unités, proposer leur
plage. Direction de paragraphe indépendante de la langue UI, ponctuation et nombres traités par le
moteur bidi. Afficher l’origine de la police, la version de graphie et les glyphes indisponibles.
L’inspecteur ne propose les limites de mots alignés que si les timings existent. Éditer une phrase
invalide seulement les mappings touchés ; une plage non réconciliable passe en revue avec l’ancien
texte. Vérifier arabe diacrité, ligature, arabe/français avec nombres, chinois sans espaces et
sélection au clavier en RTL.

## Améliorations issues de la lecture

Les observations sont des faits de code. Les conséquences sur la facilité d’usage restent des
hypothèses ; les essais proposés servent à les départager.

| Décision                                  | Observation reproductible                                                                                                                                                                                                                                                                                                                     | Impact attendu, risque et recommandation à tester                                                                                                                                                                                                                            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1 • Distinguer trois coupes              | D src/lib/classes/tracks/SubtitleTrack.svelte.ts#createWordBoundaryResize recalcule les propriétés ; tracks/subtitles/SubtitleSplitService.ts#inheritTranslations duplique les corrections à revoir ; SubtitleVisualMergeService.ts#canUseArabicMerge contrôle une fusion visuelle.                                                           | Éviter de perdre une correction en visant un raccord temporel. Risque de trois commandes qui se ressemblent. Comparer les intitulés en demandant à un traducteur de recaler sans changer les mots, puis de redistribuer un mot.                                              |
| N2 • Expliciter la portée                 | D src/lib/components/TitleBarTools.svelte#importSrtTranslation est éloigné de tabs/translationsEditor/modal/AddTranslationModal.svelte#importTranslationFromTxt (sous src/lib/components/projectEditor).                                                                                                                                      | Proposer les deux imports au choix d’édition, avec aperçu par temps ou par verset. Risque de confondre remplacement et ajout. Faire importer un SRT dans un projet déjà bilingue.                                                                                            |
| N3 • Une file de revue                    | D src/lib/services/{AdvancedAITrimming,AiTranslationBoldingService,AiWbwTranslationMappingService}.ts reconstruisent chacun lots, estimation, réponse et application. M SubtitlesEditorSettings.svelte:85–126 expose quatre modales dont le réarrangement.                                                                                    | Garder sélection et état entre tâches, tout en conservant les validations métier. Risque de cacher les erreurs sous un statut global. Faire retrouver une unité rejetée dans un lot partiellement valide. Voir [contrats](moteurs-et-revue.md).                              |
| N4 • Effets d’instance                    | D src/lib/components/modals/tools/AudioEffectsModal.svelte#previewAudioEffect produit au plus dix secondes au milieu du clip ; #applyAudioEffect ajoute un asset puis change assetId. Natif src-tauri/src/commands/media.rs#apply_audio_effect_args.                                                                                          | Écouter l’effet au raccord et corriger son ordre sans dupliquer l’audio. Risque de latence. Essai PCM de seek et de bypass décrit dans les contrats.                                                                                                                         |
| N5 • Source et occurrence                 | D src/lib/classes/ProjectContent.svelte.ts#removeAsset propage le retrait dans les pistes ; tracks/Track.svelte.ts#removeClip applique une règle propre à la piste.                                                                                                                                                                           | Séparer les deux retraits, afficher le nombre d’occurrences avant action au chutier. Risque de confirmation inutile sur une simple coupe. Tester avec le même son posé deux fois.                                                                                            |
| N6 • Identifier le fournisseur disponible | D src-tauri/src/segmentation/local.rs:152–240 choisit interpréteur/script ; A src/lib/components/projectEditor/tabs/subtitlesEditor/modal/autoSegmentation/useAutoSegmentationWizard.svelte#startSegmentation emprunte le chemin mobile. M src/lib/services/SpeechToTextService.ts#transcribeProjectAudio exige la clé du fournisseur choisi. | Montrer source locale/distante, téléchargement et données transmises au même endroit. Risque de confondre transcription et alignement. Tester un utilisateur hors ligne avec un moteur local absent.                                                                         |
| N7 • Séparer écriture, lecture et police  | D src/lib/classes/Translation.svelte.ts#getTranslationTrimUnits et src/lib/services/FontProvider.ts#QPCFontProvider emploient unités de traduction et fontes paginées ; M src/lib/services/TranscriptMarkup.ts analyse un texte à marqueurs.                                                                                                  | Garder une sélection logique stable quand la police change et empêcher la modification accidentelle d’une āya par collage. Tester le passage du libre au canonique puis undo dans une khutba.                                                                                |
| N8 • Appliquer avec contexte              | M src/lib/services/AIProjectTranslationService.ts#applyAIProjectTranslationResults compare texte, temps et traduction avant application ; D AiTranslationBoldingService.ts#applyAiBoldValidationSuccess retrouve la traduction et remplace les indices de gras.                                                                               | Détecter un résultat devenu faux même si les indices sont encore dans les bornes. Risque de rejeter inutilement après un simple zoom ou déplacement d’un autre clip. Tester les deux cas dans la même requête.                                                               |
| N9 • Stabiliser les unités de sélection   | D src/lib/services/AiWbwTranslationMappingService.ts:252 construit les mots arabes par séparation sur espace, tandis que src/lib/classes/Translation.svelte.ts#getTranslationTrimUnits distingue les unités d’une traduction. Les indices des deux côtés ne mesurent donc pas la même chose.                                                  | Figer les unités réellement présentées avant une demande et adresser le côté source et le côté traduit séparément. Risque de désigner la ponctuation au lieu du mot voisin. Vérifier la sélection après réouverture avec chinois, diacritiques arabes et ponctuation finale. |

La force de ces hypothèses se juge par le résultat de la tâche : bonne cible modifiée, correction
antérieure retrouvable, absence de mutation au refus. Consigner séparément erreurs de sélection,
temps de recherche de la commande et besoin d’aide, sur desktop puis sur téléphone.

## Gestes sur un média son et image

Un dépôt standard depuis le chutier crée une occurrence sur la piste vidéo et une sur la piste
audio, avec une paire enregistrée dans avLinks. Si plusieurs flux sont disponibles, utiliser les
flux par défaut sélectionnés dans le chutier ; l’option explicite « audio seul » ou « vidéo seule »
crée une occurrence indépendante. Une source muette ou purement audio reste mono-occurrence. La
lecture exploite les PTS de chaque flux. Le lien sert aux gestes de montage.

| Geste               | Paire liée                                                                                                                                                                                                                                                                                                                                           | Après « Délier l’audio et la vidéo »                                                                                                                                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sélectionner        | Clic ou tap sur un membre sélectionne la paire ; le membre touché donne le contexte de l’inspecteur. Un rectangle ou une sélection multiple étend chaque paire une fois. Le symbole de liaison et le libellé accessible apparaissent sur les deux membres.                                                                                           | Le menu contextuel (clic droit ou appui long) enlève le lien en gardant le clip invoqué sélectionné. Cliquer ou toucher sélectionne ensuite une seule occurrence.                                                                |
| Déplacer            | Depuis l’image **ou** le son, appliquer le même delta temporel aux deux. L’aimantation calcule un seul delta depuis le membre saisi. Le décalage A/V, les offsets source et les effets restent intacts.                                                                                                                                              | Seuls les clips sélectionnés bougent. Les occurrences du même fichier ailleurs restent à leur place.                                                                                                                             |
| Rogner              | Poignée gauche ou droite : appliquer le même delta au bord homologue des deux clips, en conservant les décalages initiaux. À gauche, ajuster chaque sourceInUs à sa vitesse. Borner le geste aux poignées source disponibles des deux flux et à une durée positive. Afficher la limite atteinte.                                                     | Les bords du son et de l’image sont indépendants ; on peut avancer l’entrée du son pour un raccord en J ou prolonger sa sortie pour un raccord en L.                                                                             |
| Scinder au curseur  | Le curseur doit être strictement intérieur aux deux intervalles. Scinder à cet instant projet, garder les IDs gauches et leur paire, créer deux IDs droits et une nouvelle paire ; calculer chaque offset droit dans son flux, réattribuer les IDs d’instances d’effets copiées. Refuser une coupe en dehors de leur intersection.                   | Scinder la sélection seulement. Chaque moitié née d’une occurrence indépendante reste indépendante.                                                                                                                              |
| Supprimer ou copier | Suppression simple : enlever les deux occurrences et leur paire, en laissant le vide. Copier/coller crée deux nouveaux clips et un nouvel ID de paire. Les sources restent dans le chutier.                                                                                                                                                          | Suppression simple d’une seule occurrence possible. Une copie indépendante reste indépendante.                                                                                                                                   |
| Régler ou annuler   | Gain et effets audio concernent le son, cadrage et effets vidéo concernent l’image. Une mutation temporelle de paire est une transaction : une piste verrouillée ou une destination incompatible bloque tout le geste. Annuler/rétablir restaure les mêmes IDs, positions, paramètres et relations, y compris après suppression, coupe ou déliaison. | Chaque commande porte sur sa sélection ; undo d’un déplacement puis undo de la déliaison reconstitue la paire originale. La réouverture restaure les relations du manifeste ; l’historique des gestes reste propre à la session. |

Depuis **Projet → Exporter le projet**, les deux actions « Projet sans médias » et « Projet avec
médias » expliquent si le destinataire devra fournir les sources. Sur mobile, même choix dans le
menu Projet, puis sélecteur système. **Livrer → Vidéo finale** ouvre la plage, le profil vidéo et la
progression d’encodage. Le détail des commandes de montage, de leur portée tactile et de leurs
essais se trouve dans la [feuille de route](implementation-roadmap.md#socle-de-montage).
