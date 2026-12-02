# Contrats des commandes, de l’assistance et des effets

Les repères D/A/M et les décisions N1–N9 sont définis dans
[l’organisation de l’éditeur](organisation-editeur.md). Le manifeste de référence est décrit dans
[le format de projet](format-projet.md). Le mixage et les effets relèvent de la phase 04, la revue
et l’alignement de la phase 05 de la [feuille de route](implementation-roadmap.md).

## Responsabilités et propriété

```mermaid
flowchart LR
  QML --> VM[Modèles Qt et contrôleur de sélection]
  VM --> Session[EditSession • écrivain unique]
  VM --> Review[Service de revue • propriétaire des propositions]
  Review --> Registry[Catalogue des stratégies disponibles]
  Registry --> Local[Adaptateur auxiliaire local]
  Registry --> Remote[Adaptateur fournisseur distant]
  Review -->|commande validée| Session
  Session --> Doc[ProjectDocument]
  Store[Écrivain de sauvegarde] -->|lit une révision figée| Doc
  Prep[Préparation du snapshot] --> Doc
  Prep -->|si fragment| Corpus[Résolveur de corpus]
  Monitor[Transport] --> Comp[Composition et plan audio]
  Export[Job export] --> Comp
  Comp --> Snapshot[Snapshot résolu]
  Prep -->|produit| Snapshot
```

```mermaid
classDiagram
  EditSession *-- ProjectDocument
  EditSession *-- CommandHistory
  ProjectDocument *-- Track
  Track --> Clip : appartenance via trackId
  ProjectDocument *-- AVLink
  AVLink --> Clip : audioClipId et videoClipId
  Clip --> Asset : assetId et streamIndex
  ProjectDocument *-- Asset
  ProjectDocument *-- Clip
  Clip *-- SubtitleContent
  SubtitleContent <|-- FreeText
  SubtitleContent <|-- QuranFragment
  Clip *-- EffectInstance
  ReviewJob *-- ProposalGroup
  ProposalGroup --> Clip : ID et empreinte attendue
  AudioPlan --> EffectInstance : copie immuable
```

Le diagramme de classes décrit des variantes de valeur. Une union discriminée suffit pour le contenu
; une chaîne de classes virtuelles pour les clips n’apporte rien. Le document possède les clips ; la
piste organise leurs références. Session et historique appartiennent au thread d’édition. Le job et
ses workers ne reçoivent aucun pointeur modifiable vers les clips.

## Contrat commun des assistants

1. **Portée.** Partir des IDs sélectionnés ; étendre explicitement à la plage d’entrée/sortie, à
   l’état « à revoir » ou au projet. Figer les cibles au lancement. Afficher combien seront
   traitées, ignorées ou verrouillées et pourquoi, l’édition active, la langue, le fournisseur, le
   coût estimé si connu et les données envoyées. Les voisins nécessaires au contexte peuvent être en
   lecture seule.
2. **Demande.** Chaque outil décrit ses prérequis, construit des lots avec ID opaques, normalise la
   réponse et propose un changement typé. Un ordonnanceur commun gère concurrence bornée, attente,
   progression par lots et annulation. Streaming de l’état possible ; seul un lot terminé et validé
   devient comparable. Mode manuel copier le prompt / coller la réponse emprunte le même validateur.
   Une relance traite seulement les échecs sélectionnés.
3. **Comparaison.** Un groupe de propositions contient jobId, identité de projet, révision de
   départ, dépendances lues, empreinte de chaque champ consommé, changements avant/après, erreurs et
   critère d’atomicité. Journal et résultats non appliqués restent dans la session. Desktop présente
   original et proposé synchronisés ; sur mobile, bascule sur la même ligne avec lecture en boucle
   et différences textuelles accessibles, y compris sans couleur.
4. **Application.** Une édition ailleurs incrémente la révision. Si elle a changé, vérifier les
   empreintes des dépendances du groupe ; reconstruire la commande avec la révision courante
   seulement si elles concordent. Un changement du texte source, du découpage nécessaire, de
   l’édition ou de la version de tokenisation invalide la proposition dépendante. Marquer « source
   modifiée », permettre comparaison et recalcul. Contrôler à nouveau sous le verrou logique
   d’édition lors du commit. Afficher les groupes éligibles avant de soumettre. Tout le
   sous-ensemble soumis réussit en une commande ou le document reste inchangé.
5. **Cycle de vie.** Préparé → en cours / attente → disponible, partiel, échoué ou annulé → appliqué
   ou rejeté par groupe. Annuler une requête interrompt le travail en vol, ignore les réponses
   tardives et laisse le choix de garder ou écarter les groupes déjà prêts. Une annulation pendant
   le commit se résout selon le résultat atomique de la commande. Après application, « Annuler »
   utilise l’historique commun ; le rétablissement rejoue les valeurs acceptées sans nouvel appel
   réseau. Fermer le projet invalide le job et libère ses ressources.

| Outil, entrée et source                                                                                                                                                                                                                                                                                 | Unité, résultat et oracle propre                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AI Translation Trimmer • Traductions, fragments partiels ; D src/lib/components/projectEditor/tabs/translationsEditor/modal/AdvancedAITrimmingTab.svelte → src/lib/services/AdvancedAITrimming.ts#buildAdvancedTrimVerseCandidates, validateAdvancedTrimBatchResult, applyAdvancedTrimValidationSuccess | Choisir l’édition ; regrouper les fragments de la même occurrence d’aya, fournir le texte intégral et les plages déjà verrouillées. Relire et corriger chaque fragment dans la comparaison. Vérifier indices, absence de doublons et couverture du texte requis. Afficher le groupe, puis appliquer ou refuser ensemble les changements interdépendants du verset. Le validateur retrouve dans l’édition les unités du texte proposé. |
| AI Bold Assistant • sélection de traductions, AiBoldModal.svelte (même dossier) → D src/lib/services/AiTranslationBoldingService.ts#validateAiBoldBatchResult, previewAiBoldInlineRuns, applyAiBoldValidationSuccess                                                                                    | Par segment : indices de mots à mettre en gras. Contrôler cible et indices dans le texte figé, prévisualiser typographie ; remplacer seulement l’attribut gras, conserver couleur et soulignement. Liste vide valide = retrait du gras proposé.                                                                                                                                                                                       |
| AI Word-by-Word Translation • édition et mots sources, AiWbwTranslationModal.svelte → D src/lib/services/AiWbwTranslationMappingService.ts#normalizeAiRanges, applyAiWbwTranslationValidationSuccess                                                                                                    | Par segment, un mot peut avoir plusieurs plages ; chaque index arabe attendu doit être couvert, bornes traduites inclusives valides, ponctuation suivante selon règle du service. Afficher mot source et unités correspondantes en lecture. Application à la table de correspondance uniquement.                                                                                                                                      |
| Scission assistée, D src/lib/services/AiSubtitleSplittingService.ts ; réarrangement, M src/lib/components/modals/tools/RearrangeSubtitlesModal.svelte → src/lib/services/SubtitleRearrangementService.ts#rearrangeProjectSubtitles                                                                      | Comparer la suite de mots et les futures frontières avec écoute du bloc entier ; accepter le bloc si les mots attendus restent ordonnés et si temps et traductions peuvent être réconciliés.                                                                                                                                                                                                                                          |
| Transcription et correction, M SpeechToTextModal.svelte et CorrectTranscriptionModal.svelte → src/lib/services/SpeechToTextService.ts#transcribeProjectAudio et SubtitleCorrectionService.ts#applySubtitleCorrections                                                                                   | Transcription dépend du média, trim et temps projet. Proposer des clips et signaler recouvrement ; confirmer explicitement tout remplacement. Correction dépend du texte et propose une modification locale. Écouter avant de cocher ; distinguer un silence d’un échec fournisseur.                                                                                                                                                  |
| Détection de références et traduction mixte, M src/lib/services/ReferenceDetectionService.ts#detectProjectReferences et AIProjectTranslationService.ts#applyAIProjectTranslationResults                                                                                                                 | Comparer phrase originale, plage détectée, lecture canonique ou citation incertaine ; une citation seule ne charge pas le corpus. Pour traduire, séparer reformulation libre, citation et sélection d’unités de l’édition publiée. Protéger les passages déjà revus.                                                                                                                                                                  |
| Plages par sens, D src/lib/services/MeaningExportRangeService.ts#validateMeaningExportRanges                                                                                                                                                                                                            | La sortie est une sélection de plages de livraison avec durée maximale et couverture optionnelle. L’acceptation prépare la file d’export ; elle ne découpe pas les clips sources.                                                                                                                                                                                                                                                     |

**Recoupement Android.** Dans A,
src/lib/components/projectEditor/tabs/translationsEditor/modal/AiBoldModal.svelte:347–361 appelle le
transport streaming puis le validateur ; AiWbwTranslationModal.svelte:393–396 et 468 réunit réponses
collées et transport automatique. Conserver cette équivalence sur téléphone dans la file commune, y
compris si le clavier masque temporairement la comparaison. L’accessibilité d’un compte ou d’un
modèle précis reste à qualifier en exécution.

**Frontière de l’outil.** Contrat proposé : décrire l’éligibilité de chaque cible avec une raison ;
préparer des lots immuables et la liste des champs lus ; valider une réponse contre ce lot et
retourner des groupes de changements typés. L’ordonnanceur possède l’ID du job, les tentatives et
l’arrêt. L’outil connaît la couverture des mots ou des extraits. Seule la session sait appliquer ou
inverser les changements. Ajouter un nouvel assistant requiert son contrat d’entrée/sortie, son
comparateur métier et un test de réponse périmée ; les transports et la liste de tâches sont
réutilisés.

### Parcours des outils et mode sans clé

L’entrée **Assistance** s’ouvre sur la sélection. En récitation, elle propose l’alignement et le
traitement de fragments ou d’éditions. En vidéo parlée, elle propose transcription, correction,
réarrangement, détection et traduction. Les identifiants de moteurs et les clés se règlent dans les
préférences. Les résultats utilisent les mêmes commandes de revue.

Pour chaque action IA portant sur du texte, proposer **Copier le prompt** puis **Coller la réponse**
depuis cette action, y compris pour le découpage de traduction, le gras, le mot à mot, la
correction, la détection et la traduction structurée. Générer localement le prompt et le format de
réponse depuis le lot figé, puis appliquer au contenu collé les mêmes validations et révisions qu’à
une réponse de fournisseur. Montrer les données du lot avant copie. Le mode manuel fonctionne avec
un profil sans clé. La transcription audio et l’alignement audio disposent de capacités propres,
dont les moteurs locaux ou l’import d’un résultat selon la plateforme.

## Segmentation et installation

Le service de segmentation fixe la sémantique du résultat. Sa stratégie `IAligner` (contrat de
l’architecture) est sélectionnée par `engineId` stable. Descripteur proposé : ID, version du
protocole, types d’entrée (audio, mots existants, JSON), tâches (segmenter, réaligner),
langues/lectures, granularité (segment/mot), CPU/GPU, plateformes, fonctionnement hors ligne,
modèles requis et taille connue. Séparer capacités annoncées et disponibilité sondée (modèle absent,
version incompatible, clé refusée, mémoire insuffisante). Le contrôleur demande les options
compatibles avec le projet et explique les indisponibilités. Une transcription de parole ne promet
aucune référence coranique ; elle peut partager le transport et la revue sans être forcée
d’implémenter le contrat d’alignement coranique.

Entrée immuable : projet, ID et empreinte du média, intervalle monté et mapping source, lecture et
version, fragments éventuels, options validées, génération, signal d’arrêt. Sortie : segments et
mots éventuels en microsecondes relatifs à la plage fournie, références optionnelles, provenance,
confiance facultative et avertissements. Le service mappe une seule fois vers la timeline, vérifie
ordre, bornes et compatibilité des références puis construit les groupes de revue. Un import JSON
est un adaptateur de données, sans installation de moteur. Ne jamais substituer du cloud à une
demande locale au seul motif qu’un mot est absent.

**Distribution recommandée sur desktop.** Paquet facultatif versionné par OS/architecture dans le
répertoire applicatif de moteurs : un exécutable auxiliaire qui pilote son runtime isolé et ses
bibliothèques, plus modèles adressés par version/empreinte dans le magasin partagé. Motivation
concrète : D src-tauri/src/segmentation/{python_env,requirements,install,local}.rs résolvent
l’interpréteur, installent les dépendances et lancent un script. Une bibliothèque liée au processus
Qt simplifierait les appels mais impose ses dépendances et ses défaillances à tout l’éditeur. Un
dossier de scripts dépendant du Python de l’utilisateur rend le diagnostic et la reproduction
difficiles. Conserver un seul protocole local versionné (requête, progression, résultat, annulation)
sur flux privés, un répertoire temporaire privé par job, désactivation si protocole incompatible.
Télécharger en staging, vérifier manifeste et empreintes, activer atomiquement ; conserver
l’ancienne version tant qu’un job l’utilise. Comparer tailles, démarrage à froid et compatibilité
CPU sur les trois OS avant distribution.

**Android.** Conserver cloud et import en première livraison de segmentation (A
useAutoSegmentationWizard.svelte.ts). Envisager un backend natif empaqueté avec l’app et modèles
comme données si précision, RAM, taille et chauffe sont acceptables sur deux SoC. Ne pas baser le
parcours sur le téléchargement et l’exécution d’un binaire desktop. Même point d’extension pour un
futur backend iOS qualifié. Ajouter un moteur exige un adaptateur, son descripteur dans le registre
de construction et les tests de contrat (silence, offsets, répétition, annulation, résultat sans
mots). Aucun branchement par marque de moteur dans QML, ProjectDocument ou l’export.

## Effets audio non destructifs

Sur le clip audio, conserver une liste ordonnée d’instances versionnées avec ID, paramètres et
enabled. Le descripteur du type définit unités, bornes, valeurs par défaut et capacités ;
l’inspecteur dérive les contrôles de ces métadonnées. Le processeur reçoit des blocs PCM float,
fréquence et canaux fixés, contexte de seek et options figées. Il déclare latence et durée de queue,
accepte reset/traitement/drain. Un registre de fabriques suffit ; les instances privées du transport
et de l’export partagent des paramètres, jamais l’état interne d’un filtre.

Décoder → trim/vitesse → rééchantillonner à la fréquence du projet → effets dans l’ordre → gain de
clip → sommer les clips d’une piste → appliquer son gain → mixer les pistes → périphérique ou
encodeur. Compenser le retard algorithmique avant la sommation. Tronquer d’abord la queue à la fin
du clip pour conserver la durée du montage. Écouter le résultat sur une coupe avec écho. Après seek,
réinitialiser et décoder le pré-roll requis avant d’émettre. Si un processeur ne peut pas
reconstruire son état dans le budget de lecture, proposer un cache PCM borné indexé par empreinte
source, plage, cadence et paramètres ordonnés. Bypass conserve la place et les paramètres ; un effet
inconnu reste sérialisé et identifié, la sortie affectée demande résolution ou bypass explicite. Une
seconde occurrence du même asset peut avoir une pile différente.

D src-tauri/src/commands/media.rs#apply_audio_effect_args et AudioEffectsModal.svelte:64–103
définissent les quatre effets de départ (débruitage, clarté, ajout d’écho et réverbération) ;
reprendre leurs unités dans le format. L’ajout d’un type demande son descripteur et sa fabrique,
puis tests de bornes, identité en bypass et parité PCM. La pile est un simple tableau ; ni moteur de
scripts ni API de plugins tiers requis.

## Trois gestes, de l’écran au disque

```mermaid
sequenceDiagram
  actor U as Éditeur
  participant UI as Contrôleur QML
  participant R as Revue
  participant S as EditSession
  participant D as Document
  participant P as Préparation aperçu
  participant F as Sauvegarde
  U->>UI: Relâcher une limite de temps
  UI->>S: MoveBoundary(ids, temps, révision)
  S->>D: Valider les voisins puis modifier inUs/outUs
  S->>P: Invalider les plages touchées
  S->>F: Snapshot révision N
  U->>R: Accepter les extraits cochés
  R->>S: ApplyGroups(empreintes, avant/après)
  S->>D: Valider le groupe et écrire translations
  S->>F: Snapshot N+1
  U->>UI: Relâcher le gain de présence
  UI->>S: SetEffectParam(clipId, instanceId, presenceDb)
  S->>D: Remplacer un paramètre dans effects
  S->>P: Recompiler le plan audio affecté
  S->>F: Snapshot N+2
```

Pendant un glisser ou un réglage audio, la préécoute est transitoire. Annuler le geste écarte cette
valeur. Le relâchement réussi crée une entrée undo. Après chaque commit, le modèle émet les IDs
touchés et le constructeur de snapshot invalide aussi les runs de traduction concernés. L’écrivain
peut regrouper N à N+2 ; il acquitte la révision effectivement écrite. Un export déjà commencé garde
son snapshot.

**Autre cas révélateur :** l’utilisateur rattache le second clip d’une khutba à une āya pendant un
calcul de gras sur le premier. Une commande remplace le contenu du second, maintient ID, temps et
style et ouvre les éditions compatibles. Une proposition qui ne lisait que le premier clip reste
applicable ; celle d’un trimmer qui lisait les deux voisins doit être recalculée. Tester cette
divergence et la réouverture des deux types dans le même document.
