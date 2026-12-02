# Organisation du travail et décisions de navigation

Les repères D (desktop), A (Android) et M (Minbar) désignent les commits de [l’audit](README.md).
Dans M, l’étape « Checkout mobile branch » de `.github/workflows/build-android.yml` récupère
`mobile-qc`. Ce workflow documente la provenance du paquet Android. La disponibilité des écrans
Minbar reste à éprouver sur téléphone, comme les adaptations V4 décrites ici.

## Navigation logique

```mermaid
flowchart TD
  Accueil[Projets et statuts] --> Nouveau[Choisir le parcours du projet]
  Nouveau -->|Récitation| Corpus[Sous-titres • sélectionner les mots]
  Nouveau -->|Vidéo à sous-titrer| Parole[Sous-titres • saisir une phrase]
  Accueil -->|Reprendre| Montage
  Montage --> ProjetEditable[Projet • Exporter le projet]
  ProjetEditable --> Sans[Projet sans médias]
  ProjetEditable --> Avec[Projet avec médias]
  Corpus <--> Montage[Montage • chutier, moniteur et timeline]
  Parole <--> Montage
  Montage <--> Traductions[Texte • éditeur de traduction contextuel]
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

| Capacité et contexte          | Entrée desktop                                                                                                                                                               | Entrée mobile et portée                                                                                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR01–PR16, I01, lots          | Accueil → choisir un parcours et retrouver les projets par recherche, tri et statut. Menu Projet pour réglages, sauvegardes et échange éditable V4.                          | Accueil et filtre de statut. Menu Projet pour les échanges. Compte, clés et moteurs dans les réglages de l’application.                                                   |
| ME01–ME06, TL02, TL11         | Chutier → fichiers, QUA et Stock. Pinterest par défaut, Pexels/Pixabay via réglages. Le moniteur source prépare le dépôt. Inspecteur pour vitesse, gain, fondus et effets.   | Médias → insérer au curseur. Feuille du clip pour ses réglages et en-tête de piste pour le volume et le muet. Retirer du montage et retirer du chutier restent distincts. |
| MO01–02, TL01–10              | Moniteur → Guides. Timeline → I/O, sélection des clips suivants, déplacement et coupe. Montage → Hifz prépare et applique une transformation automatique.                    | Menu Plage sur la règle, appui long et poignées. Hifz ouvre la configuration des répétitions, pauses et pistes affectées.                                                 |
| CO01–13, MB01–04              | Texte → Sous-titres de récitation ou transcription selon le contexte. Le raccourci de début du prochain clip mémorise le curseur. Assistance sur la sélection.               | Feuille Texte ou Mots selon la ligne. Le bouton Ajouter expose la commande de début. Le rattachement à une āya utilise le sélecteur de verset.                            |
| TR01–10, MB05                 | Texte → Traductions : éditeur d’unités et découpage assisté en récitation, édition de phrases et annotations en parole. Import SRT puis association explicite à une édition. | Feuille de traduction avec édition active, unités sélectionnables et commandes d’écoute. Passer d’une ligne à l’autre sans changer la tête de lecture.                    |
| ST01–10                       | Inspecteur → style de piste ou d’édition, réglages du clip et copie d’attributs. Bibliothèque → modèles de titre, styles locaux et Communauté.                               | Feuille Aspect. La bibliothèque expose Mes styles et Communauté depuis la même entrée.                                                                                    |
| EX01–13                       | Livrer → file de rendus de plages, sous-titres Unicode/QPC, chapitres par repères. Avancé → PNG par sous-titre. Lien discret vers l’éditeur externe de miniature.            | Résumé de la plage, du format et de la destination système. Ouvrir ou partager le fichier depuis le résultat.                                                             |
| Signe-page et réflexion, PR15 | Menu Compte pour Quran ID. Actions de verset pour signet, notes privées et publication explicite de réflexion après relecture.                                               | Mêmes commandes dans la feuille d’āya, avec authentification au besoin.                                                                                                   |

## Un atelier de texte, deux autorités sur la source

Le parcours Parole suit Minbar M. Les commandes de transcription, correction, réarrangement et
détection de références sont exposées dans `SubtitlesEditorSettings.svelte`. Le service
`AIProjectTranslationService` et ses brouillons structurés servent les phrases et citations. Le
parcours Récitation reprend la sélection des unités publiées et le découpage assisté de Quran
Caption D.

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

L’import ajoute une source compatible au chutier. La timeline change au dépôt ou à l’insertion au
curseur. Un dépôt audio et vidéo crée les deux occurrences sur leurs pistes et la paire dans
`avLinks`. Utiliser les flux par défaut sélectionnés dans le chutier. Les options « audio seul » et
« vidéo seule » créent une occurrence indépendante, comme le dépôt d’une source audio seule, d’une
vidéo muette ou d’une image. La lecture exploite les PTS de chaque flux temporel. Le lien sert aux
gestes de montage.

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
