# Les projets de discours dans Quran Caption V4

La base de comparaison est `qc/v4` à `5b17e81c`. La référence fonctionnelle est `minbar-caption` à
`a4b03a89`. Le port se trouve sur
[qc/v4-minbar](https://github.com/zonetecde/QuranCaption/compare/qc/v4...qc/v4-minbar). La
comparaison couvre les écrans, raccourcis, commandes de piste, services de traitement, fichiers de
style, sources Rust et formats de sortie. Les trois inventaires détaillés ci-dessous permettent de
retrouver les implémentations et les tests.

## Couverture

| Parcours                 | Traitement dans V4                                                                                                                                                                                                                               | Vérification ou détail                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Création et bibliothèque | Choix entre récitation et discours, intervenant ou réciteur, nom, format et catégorie indépendante. Les recherches, fiches, opérations de copie et sauvegardes partagent le modèle V4.                                                           | `CreateProjectModal`, `ProjectDetailCard`, `ProjectService`, `V4Flow`      |
| Fichier et session       | Le codec conserve `kind` et les métadonnées propres au projet, y compris lors de l'import. Un segment incompatible avec la nature du projet ou privé de sa traduction structurée est refusé.                                                     | `core/document.ts`, `editor/session/projectFile.ts`, `ProjectFile.spec.ts` |
| Média et timeline        | Import, transport, vitesse, décalage, recherche et menu contextuel V4. Le menu dirige la saisie, les transferts de mots, les coupes, les suppressions et les fusions vers la piste concernée.                                                    | [Édition de la parole](minbar-subtitles.md)                                |
| Sous-titres              | Bande des mots bruts, compositeur, blocs de texte, citations, sélecteur de versets et de mots, transformations, calage, écoute, correction, filtres et raccourcis. Le sélecteur de récitation reste dans son onglet habituel.                    | [Édition de la parole](minbar-subtitles.md)                                |
| Traductions              | Ajout, visibilité, réinitialisation et suppression par langue. Texte libre, citations, choix d'édition, sélection partielle, remplacement manuel, styles par mot, synchronisation, relecture et filtres.                                         | `speechTranslations`, `core/speechParts.ts`, `SpeechTrack.spec.ts`         |
| IA                       | Transcription Groq et ElevenLabs, traitement par lots, correction, réorganisation, détection de versets et citations, traduction structurée et proposition d'extraits. Les préférences de transcription et les clés de l'IA texte sont séparées. | [Fournisseurs, modèles, traitements et annulation](minbar-ai.md)           |
| Styles et scène          | Trois sélecteurs pour la source et chaque langue. Surcharges, préréglages, polices coraniques, effets, nom de l'intervenant et calligraphies. Les groupes de fusion visuelle peuvent viser la source, les traductions ou les deux.               | [Styles et composition native](minbar-styles.md)                           |
| Sorties                  | MP4 et extraits dans la file native, SRT et VTT avec langues, numéros et ornements, JSON des segments et fichier projet V4. Les outils de chapitrage coranique et de miniature dédiés à la récitation sont masqués pour la parole.               | `Exporter`, `ExporterWorkspace`, `SpeechMeaningExportService`              |
| Écrans étroits           | Les éditeurs utilisent les panneaux adaptatifs, commandes tactiles, volets de paramètres et de prévisualisation, sélection par glissement et retour Android. Le compositeur garde le brouillon lors d'une rotation.                              | `TranscriptComposer.svelte.spec.ts`, `SpeechAiWorkflow`, `V4Flow`          |

## Contrat d'édition

Le paramètre `kind` du fichier V4 détermine l'éditeur et la piste. La catégorie du projet reste
libre. `getSubtitleTrack()` donne la piste commune. Les commandes de transcription demandent une
`SpeechTrack` et celles de récitation une `SubtitleTrack`. Les deux utilisent les médias, les
sessions, l'historique, le stockage et le moteur graphique de Quran Caption. L'interface conserve le
vocabulaire du discours même quand une clé historique de style s'appelle `arabic` ou `reciter-name`.

Chaque segment de discours contient un tableau ordonné `parts`. Chaque portion possède un
identifiant stable et un type `text`, `citation` ou `quran`. Une citation `10:30` reste une
citation. La référence d'un passage et ses éventuelles bornes de mots figurent uniquement sur sa
portion. Chaque langue associe ses textes, sélections, saisies manuelles, styles et liens mot à mot
à ces identifiants. Le compositeur, les assistants et la scène utilisent les mêmes portions.

**Compatibilité du fichier de développement.** Les premiers fichiers V4 de discours qui stockaient
des segments sous forme de chaînes à marqueurs ou des traductions de discours sous forme de quatre
dictionnaires parallèles sont refusés à l'ouverture. Aucune migration automatique n'est effectuée.
Les traductions de récitation conservent leur format. Voir le
[modèle par occurrence](../architecture-v4.md#traductions-et-lectures). Le détail des coupes et des
répétitions figure dans [l'inventaire des sous-titres](minbar-subtitles.md).

Les références ajoutées après une langue sont résolues dans l'éditeur et avant les traitements qui
utilisent les traductions. Le cache ne remplace ni la saisie ni l'historique de l'utilisateur. Si
l'édition manque, le champ manuel reste accessible. Une occurrence entièrement manuelle n'exige
aucun téléchargement de son verset pour exporter la traduction. Une traduction officielle requise et
indisponible est signalée avant de produire un résultat incomplet.

## Vérification du modèle par occurrence

Les trois régressions ont été reproduites dans le compositeur sous Chromium et par des tests
TypeScript. Les tests vérifient la suppression de la première de deux citations traduites, la
suppression du premier de deux passages identiques avec une surcharge sur le second, et
l'aller-retour d'une citation numérique. Le parcours `V4Flow` couvre aussi le changement de projet,
l'import, la duplication, la réouverture et l'export SRT.

Le contrôle d'architecture et Svelte passent. Les vérifications ciblées sur ordinateur couvrent 360
tests serveur et 36 tests Chromium, avec les accès natifs et les fournisseurs simulés. Les essais
natifs ci-dessous concernent la version antérieure à ce changement de format.

## Points de vigilance hérités de Minbar

- Chaque nouvelle portion doit avoir une entrée du même type dans chaque `SpeechTranslation`. La
  lecture d'un passage sans sélection explicite conserve le texte officiel par défaut.
- Les données brutes WBW arrivent en secondes, les bornes du montage en millisecondes. Utiliser
  `wordTimeMs` et `wordOffsetSeconds` à cette frontière.
- `SpeechClip.text` sert à la recherche et aux libellés. Toute commande d'édition doit conserver les
  identifiants via `parts`. Deux projections identiques peuvent décrire des portions différentes,
  notamment lors d'une réponse IA différée.

## Vérifications du port initial à `e8566282` et limites

- Le contrôle d'architecture et Svelte passent. La suite serveur compte 1 243 tests réussis et un
  benchmark ignoré. Chromium compte 482 tests réussis. La comparaison ESLint des 179 fichiers
  TypeScript et Svelte modifiés hors catalogues retrouve les 23 diagnostics déjà présents dans cinq
  fichiers de la base.
- Le parcours Chromium à 390 × 844 et 1 440 × 900 passe par le choix du projet, les onglets, la
  traduction manuelle hors ligne et le retour à l'édition officielle, la persistance, l'import, la
  duplication, le SRT et le passage à la récitation. Les tests isolent les accès natifs et les
  fournisseurs. Les tests Rust ciblés couvrent notamment les prompts, les polices et l'ordre
  bidirectionnel. Sous Windows, le lanceur de tests a reçu le manifeste de contrôles communs de
  l'application sur une copie de l'exécutable de test.
- Un scénario instrumenté isolé a parcouru les versions natives Windows et Android sur un Xiaomi
  avec une mire et un son synthétiques, une transcription simulée de quatre mots, une citation, deux
  mots d'un verset en QPC V2, une traduction française partielle et le nom d'un intervenant. Il
  vérifie annulation et rétablissement, réouverture, duplication, préparation de scène,
  prévisualisation, déplacement et encodage. Les deux MP4 décodés ont 150 images H.264 en 1 080 × 1
  920 à 30 i/s et cinq secondes d'audio AAC mono à 48 kHz. Le remplacement des polices système peut
  changer le retour à la ligne entre plateformes.
- Les réponses IA et les données de l'édition utilisée par ce scénario sont simulées. Les essais ne
  mesurent ni la qualité d'un fournisseur en ligne ni le comportement d'un long enregistrement.
  L'export Android est écrit dans un espace privé de test. L'ergonomie au clavier virtuel, les
  gestes physiques et la publication dans la galerie restent à vérifier manuellement. Les dernières
  corrections de formulaire et de validation de fichier ont été contrôlées dans Chromium et par les
  tests serveur.
- Le produit garde l'identité, les mises à jour et la distribution de Quran Caption. Les discours
  utilisent désormais la [timeline multipiste](../architecture-v4.md#montage-multipiste) et le
  mixage natif communs à la récitation. Les portions typées restent sur la piste source. La lecture
  des anciens formats Minbar ou V3 reste hors périmètre.
