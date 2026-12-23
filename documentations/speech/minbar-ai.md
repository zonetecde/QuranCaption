# Assistants de discours dans Quran Caption V4

Les projets `speech` utilisent la piste de discours du projet ouvert. Les projets `recitation`
gardent leur segmentation et leurs assistants d'alignement. Le choix de la catégorie du projet ne
change aucun de ces traitements.

## Couverture de la branche legacy-minbar-caption

| Parcours       | Traitement repris                                                                                                                                                                                         | Point d'entrée du service      |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Transcription  | Choix du clip et de la langue, vocabulaire arabe dans une autre langue, durée des lots, nombre de mots, durée et marges des sous-titres, confirmation avant remplacement                                  | `SpeechToTextService`          |
| Correction     | Texte en contexte, conversion phonétique facultative, signalement des passages incertains, écoute individuelle et validation partielle                                                                    | `SubtitleCorrectionService`    |
| Réorganisation | Regroupement sémantique, limites de durée et de mots, protection des pauses et des clips modifiés, comparaison avant application                                                                          | `SubtitleRearrangementService` |
| Références     | Recherche dans le corpus local et décision en contexte, citations indépendantes, vérification des plages de mots et des chevauchements                                                                    | `ReferenceDetectionService`    |
| Traduction     | Lots contextualisés, choix des traductions à reprendre, termes islamiques et salawat, textes libres et citations, conservation des éditions et découpe des versets partiels, filtre des passages à relire | `AIProjectTranslationService`  |
| Extraits       | Proposition de passages autonomes avec titre et contexte, vérification de leur durée, choix multiple au toucher ou avec Ctrl/Cmd, envoi à la file d'export vidéo V4                                       | `SpeechMeaningExportService`   |

La traduction utilise des identifiants courts pour les échanges avec le fournisseur. Chaque réponse
est reliée aux identifiants des portions du lot d'origine avant application. Les textes transcrits
sont littéraux. L'annotation d'une portion entière conserve son identité. Si une annotation divise
un texte traduit, sa traduction reste sur le premier texte libre non vide, ou sur la première
annotation en l'absence de texte libre. Cette répartition doit être relue. Les styles et liens mot à
mot existants protègent la portion contre une détection automatique.

La réorganisation réutilise les règles de [coupe et de fusion](minbar-subtitles.md). Les portions
déplacées entières emportent leurs traductions. L'annulation restaure les données.

## Fournisseurs et confidentialité

Les clés de transcription Groq et ElevenLabs restent dans les préférences personnelles. La clé de
l'IA texte est distincte. La section des requêtes IA règle séparément la taille des lots d'analyse
et de traduction.

- Groq accepte `whisper-large-v3` et `whisper-large-v3-turbo`. ElevenLabs accepte `scribe_v1` et
  `scribe_v2`. La commande `transcribe_audio_chunk` extrait le son du clip au décalage demandé en
  FLAC mono à 16 kHz. Elle utilise l'adaptateur FFmpeg de l'application, avec FFmpegKit sur Android,
  et libère son fichier temporaire après traitement.
- Les commandes de texte partagent le transport Chat Completions ou Responses de V4. Les réglages de
  raisonnement dépendent du fournisseur et du modèle. Les préréglages couvrent OpenAI, Gemini, Groq,
  DeepSeek et OpenRouter. Une adresse compatible peut aussi être saisie.
- Pour chaque opération sur le texte, le mode manuel prépare localement les consignes via
  `prepare_manual_ai_prompt`. L'utilisateur choisit où les copier. La réponse doit correspondre à
  l'identifiant de la demande et au même schéma métier que la réponse API.
- Les tests simulent les réponses natives et les clés. Ils ne mesurent ni la qualité linguistique,
  ni les quotas, ni la disponibilité des fournisseurs. Le journal des échanges IA et la télémétrie
  spécifique de Minbar ne sont pas repris.

## Intégrité du montage

Les services reçoivent le projet et les paramètres. `projectTask` capture la session et la révision
avant la préparation. L'adaptateur `services/providers/speech.ts` vérifie la validité et le signal
d'annulation aux frontières des appels natifs. Les plans différés vérifient à nouveau les sources
avant toute écriture. Une modification manuelle, même suivie d'un retour à l'ancien texte, impose
une nouvelle analyse. La vérification automatique d'un segment pendant l'écoute reste indépendante.

Chaque application modifie la piste dans une commande synchrone de l'historique de la session. La
transcription brute garde les mots en secondes absolues sur le montage. Les clips conservent leurs
temps relatifs en secondes et leurs bornes en millisecondes. L'annulation de l'insertion restaure
simultanément les clips, le texte brut et la progression des étapes.

Une annulation empêche la suite des traitements. Une requête déjà transmise au fournisseur peut
terminer et être facturée. Le bouton d'arrêt de traduction laisse les lots en cours finir puis
conserve les traductions validées si le projet est toujours à jour.

## Vérifications ciblées

Les suites serveur des six services couvrent les limites de lots, les erreurs réseau, les réponses
mal formées, les changements de session, les éditions concurrentes et l'annulation. Les suites
Chromium couvrent les paramètres, les fenêtres des assistants et les contrôles de correction et
d'extraits sur un écran de 390 × 844. Les scénarios `SpeechAiWorkflow` utilisent les vrais
composants et services avec des réponses Tauri simulées.
