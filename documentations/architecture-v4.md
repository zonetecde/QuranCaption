# Architecture TypeScript de Quran Caption V4

[Suivi et preuves](v4-suivi.md) · [Historique](history.md) · [Fournisseurs](providers.md) ·
[Styles](video/style-json.md) · [Rendu](video/rendering.md) · [Export](video/video-export.md)

Pour démarrer, consulter le [guide de développement](../DEVELOPMENT.md). Les chemins TypeScript
abrégés ci-dessous partent de `src/lib/`. Les chemins Rust partent de `src-tauri/src/`.

## Modèle en mémoire

Le montage, l'état des commandes et l'interface ont trois propriétaires distincts. Dans l'éditeur,
`getProjectSession(project)` associe chaque instance à une session via une `WeakMap`. Le document de
cette session partage `detail` et `content` avec le projet réactif. Il n'existe donc qu'une version
mutable des clips. Deux instances portant le même identifiant ont chacune leur historique. Les tests
Node emploient directement des objets TypeScript.

```mermaid
classDiagram
    class ProjectSession {
        document
        history
    }
    class ProjectStore {
        load(id)
        detail(id)
        save(project)
        delete(id)
    }
    class History {
        revision
        mutation
        dirty
        checkpoint(withinGesture)
        track(label, mutate)
        begin(label)
        commit()
        cancel()
        undo()
        redo()
    }
    class Project {
        kind
        detail
        content
        projectEditorState
    }
    class ProjectDetail {
        id
        projectType
    }
    class Track {
        id
        type
        clips
    }
    class Clip {
        id
        type
        startTime
        endTime
    }
    class ProjectFile {
        version
        kind
        detail
        content
        preferences
    }
    ProjectStore --> ProjectFiles
    ProjectStore --> ProjectCodec
    ProjectCodec --> ProjectSession
    ProjectCodec --> ProjectFile
    ProjectSession *-- History
    ProjectSession --> ProjectContent : document.content
    ProjectSession --> ProjectDetail : document.detail
    Project --> ProjectContent
    Project --> ProjectDetail
    Project *-- ProjectEditorState
    ProjectContent *-- Timeline
    ProjectContent *-- ProjectTranslation
    ProjectContent *-- VideoStyle
    Timeline *-- "0..*" Track
    Track *-- "0..*" Clip
    Clip <|-- ClipWithTranslation
    ClipWithTranslation <|-- SubtitleClip
    ClipWithTranslation <|-- SpeechClip
    ClipWithTranslation <|-- PredefinedSubtitleClip
    Clip <|-- AssetClip
    Project ..> ProjectFile : encodeProject
```

Le fichier JSON `ProjectFile` porte une nature `kind` qui vaut `recitation` ou `speech`. La
catégorie éditable `detail.projectType` reste indépendante. L'adaptateur
`editor/session/projectFile.ts` traduit les discriminants `quran-verse` et `speech-segment` en clips
réactifs sur la piste correspondante. Un segment de discours peut contenir plusieurs extraits
coraniques. Les noms des constructeurs et les clés du registre restent internes.
L'[inventaire des discours](speech/minbar-v4.md) décrit les ancres et les parcours des deux
éditeurs.

Les préférences de réouverture sont sérialisées à part. La sélection, le focus de saisie, les
renvois vers des clips, les gestes et l'état de lecture ne forment pas le montage. Les commandes de
plage d'export observent le sous-objet `export`. L'historique conserve aussi certains effets
explicites, par exemple le choix d'un préréglage. Un changement de zoom ou d'onglet n'ajoute pas
d'entrée.

Au démarrage, `src/routes/+layout.ts` appelle `initializeClassRegistry`. Le registre de
`classes/serialization/` associe les noms sérialisés aux constructeurs. Les modules
`classes/styles/index.ts` et `classes/timeline/tracks/index.ts` enregistrent aussi les enfants des
collections. Une suppression fondée sur la seule absence d'appels directs peut donc casser la
réouverture. Tester le décodage à froid, puis les méthodes des instances restaurées.

## Traductions et lectures

```mermaid
classDiagram
    TranslationProgress <|-- Translation
    TranslationProgress <|-- SpeechTranslation
    Translation <|-- VerseTranslation
    Translation <|-- PredefinedSubtitleTranslation
    ProjectTranslation ..> SpeechTranslation : crée par langue
    ProjectTranslation ..> VerseTranslation : crée par édition
    SubtitleClip *-- "0..*" VerseTranslation
    PredefinedSubtitleClip *-- "0..*" PredefinedSubtitleTranslation
    SpeechClip *-- "1..*" SpeechPart : ordre source
    SpeechClip *-- "0..*" SpeechTranslation
    SpeechTranslation *-- "1..*" SpeechTranslationPart : parts
    SpeechTranslationPart --> "1" SpeechPart : id stable
    SpeechTranslationPart *-- "0..1" QuranTranslationSegment : passage
    QuranTranslationSegment ..> QuranSelection : reprend les bornes
    VerseTranslation : startWordIndex, endWordIndex, isBruteForce
```

`TranslationProgress` regroupe le statut, le motif de relecture et le calcul des filtres.
`Translation` représente un texte simple. La récitation spécialise ce texte pour un verset ou une
formule prédéfinie. `SpeechTranslation` utilise directement la progression. Pour chaque langue,
`parts[id]` contient le texte libre ou cité, ou une sélection coranique facultative avec
remplacement manuel. Les styles et les associations mot à mot sont locaux à cette entrée. Le type de
chaque entrée doit correspondre à la source. L'ordre de `SpeechClip.parts` détermine l'affichage, y
compris si un même verset apparaît deux fois. `QuranSelection` exprime des unités de l'édition
traduite, distinctes des mots arabes. La récitation conserve ses champs de sélection à plat dans le
fichier.

L’onglet Translations partage la navigation entre Continu et Focus, les volets du bureau et les
feuilles mobiles. Les préférences et la dernière position sont rattachées au projet. La liste et le
texte montent uniquement les passages proches de la fenêtre visible. La visibilité des éditions dans
cet espace est indépendante des pistes du rendu.

Les bornes de récitation sont des champs réactifs directs pour que l’historique n’enregistre chaque
écriture qu’une fois. Les plages de style et les liens sont indexés localement. Un changement
d’extrait les décale et les intersecte avec les occurrences conservées. Le champ `manuallyEdited`
permet de distinguer une édition humaine d’une simple validation.

Seul le verrou explicite de chaque piste est enregistré. Une commande structurelle utilise
`track.isLocked()` pour protéger la source et les timings dès qu’une édition est verrouillée. Une
commande limitée à une édition utilise `translationLock(project, [edition.name])`. Elle vérifie son
propre verrou et le verrou explicite de la source, sans propager le verrou des autres langues. Les
modifications de visibilité restent indépendantes. Les commandes asynchrones revérifient les verrous
avant de publier leurs résultats.

L’éditeur et les traitements IA regroupent la piste complète avec `translationRows` avant d’exclure
les formules prédéfinies. Une formule intercalée sépare deux occurrences du même verset.

Les drapeaux de l’éditeur, Fetch et le découpage IA partagent les contrôles de plages de
`editor/translations/coverage.ts`. Une reprise ou une discontinuité démarre une nouvelle occurrence.
Les bords non récités et les textes personnalisés ne créent pas de lacunes. Les drapeaux évoluent en
direct. En récitation, le filtre conserve le verset entier et fige les résultats jusqu’à sa
réapplication ou à la réouverture de l’espace de travail.

Le crayon ouvre un champ local. Une modification effective ou une validation explicite appelle
`reviewTranslation` dans la transaction de l’utilisateur. Le voisin validé reste protégé. Le
remettre à vérifier autorise son recalcul immédiat au prochain ajustement du passage précédent. Les
segments fournis comme contexte à l’IA restent en lecture seule. Les indices contigus conformes à la
source priment sur la recherche textuelle. Une référence répétée passe dans un lot distinct afin que
la réponse identifie une seule occurrence.

Pour le discours, `hasSpeechTranslation` exige chaque texte source non vide, chaque citation et
chaque passage coranique résolu, y compris par l’édition officielle. Les zones vides autour des
ancres restent facultatives. La validation, la progression et les cibles IA suivent cette règle.

Le catalogue public des éditions est partagé. Les langues activées, les textes enregistrés et le
cache de chapitres par fournisseur appartiennent au projet. Une coupe ou une segmentation prépare
ses traductions dans un brouillon qui relit d'abord les versets enregistrés, y compris les imports
hors ligne. Seules les données de la révision confirmée sont intégrées dans la transaction.
L'avancement des étapes IA de discours appartient à la piste. La vue conserve les interactions et
les options de saisie.

**Rupture du format expérimental.** Le codec V4 exige `type: 'speech'` et une table `parts` par
langue. Il refuse les anciens dictionnaires parallèles `partTexts`, `quranSegments`, `partStyles` et
`partWbwRanges`. Les projets expérimentaux à marqueurs restent exclus. Aucune conversion automatique
n'est exécutée.

`core/quran.ts` consulte localement le nombre de mots de chacun des 6 236 versets, indexé par
sourate et verset. Le test du corpus compare cet index aux fichiers livrés. Le projet conserve les
coordonnées Hafs. Les références natives non Hafs passent par les tables locales de la lecture avant
validation canonique. Les lectures d'affichage sont Hafs, Warsh, Qaloon, Shouba, Doori, Soosi, Bazzi
et Qumbul. L'aligneur accepte les quatre premières. Les références externes et les portions de
discours comptent les mots à partir de 1. Les indices d'un `SubtitleClip` commencent à 0. Les deux
bornes sont inclusives. `wordIndexInVerse` vérifie aussi la sourate et le verset du mot à la coupe.
La validation renforcée peut refuser un fichier expérimental contenant un passage inexistant.

## Dépendances

```mermaid
flowchart TD
    UI[Éditeur] --> H[ProjectHistoryManager]
    UI --> G[globalState et modales]
    B[Lots] --> S
    G --> A
    UI --> S[Services de projet et de traitement]
    UI --> R[Scène native]
    H --> A[editor/session/projectSession]
    S --> A
    S --> L[editor/translations/translationEdits]
    L --> A
    L --> M
    S --> D[core/ProjectStore]
    S --> F[editor/session/projectFile]
    S --> P[Adaptateurs de fournisseurs]
    S --> FS[platform/atomicWrite]
    A --> C[core TypeScript]
    F --> C
    F --> M[Classes réactives]
    M --> C
    M --> A
    G --> M
    R --> M
    R --> C
    R --> V[Résolution de styles]
    P --> T[IPC et transports]
    FS --> T
    UI --> X[Coordinateurs desktop et Android]
    X --> R
    X --> T
    T --> N[Rust, wgpu et FFmpeg]
```

Le projet est fourni aux services. Une méthode de piste ou de clip retrouve sa session par l'objet
observé par `History`, indépendamment de son identifiant ou de la vue active. `editDocument` ouvre
une commande dans cet historique. Un objet provisoire peut être préparé sans session. Une instance
déjà liée à un autre historique doit être copiée. Les commandes reçoivent le temps de coupe, la
piste et les options de l'appelant.

`switchEditor` détache l'observateur et annule le signal de l'ouverture précédente.
`projectTask(project)` capture la révision du projet et le signal de sa vue éventuelle.
`projectTask(project, true)` suit uniquement le document, y compris en cas de navigation. Le projet
visible reçoit les notifications de changement par `projectChanged`. `editor/selection/selection.ts`
manipule la sélection du projet fourni et rejette les occurrences d'une autre instance.
`reconcileSelection` rétablit les références valides après modification. La vue prend en charge les
modales, la restauration du zoom WBW et le plein écran. Les fournisseurs de texte publient une
révision du corpus que l'aperçu observe lorsqu'il est monté.

`npm run check` lance `scripts/check-architecture.js`. Le premier graphe couvre les imports
statiques, différés et de types de TS, JS et des scripts Svelte résolus localement. Le second
utilise l'AST TypeScript pour retenir les liens statiques à l'exécution. Un cycle statique entre
modules fait échouer le contrôle. Une référence récursive d'un composant Svelte est admise. Le cœur
refuse aussi les cycles du premier graphe, les dépendances externes et les API du navigateur. La
scène et les résolveurs de style contrôlés excluent les lectures directes de `globalState` et les
imports directs de composants, routes ou runes. La préparation de scène reçoit la cadence et les
bornes sans consulter `projectEditorState`. Le contrôle couvre également les pistes, les classes de
sous-titres et de traduction, la segmentation, les commandes IA, la normalisation audio, Hifz et les
modifications de style. Il y interdit les dépendances directes à `globalState`,
`ProjectHistoryManager`, `projectEditorState`, aux composants et aux notifications visuelles.

Le contrôle parcourt aussi les dépendances statiques transitives du rendu et du codec V4. Un
réexport ou un import intermédiaire qui les relie à `globalState` ou aux composants réintroduit le
couplage et doit être corrigé à sa source. Les classes de document restent réactives. La
bibliothèque, la navigation de relecture, les raccourcis et les dialogues média utilisent l'état de
l'application. `ProjectService.save` écrit le document seul. `saveAndIndex` publie aussi son résumé.
La génération SRT et VTT prend le projet en paramètre. L'encodage vidéo dépend encore du
coordinateur, du moniteur et de l'hôte Tauri. Un worker autonome devra recevoir ses options
d'export, ses ressources, son annulation et sa destination, et gérer les conflits de fichiers entre
processus.

| Domaine                         | Choix et raison                                                                                                                                                                                                                                     |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Montage                         | Extraire les règles de temps, de sélection de plans et de coupe dans `core`. Garder les objets réactifs pour ne pas casser les liaisons et références de l'éditeur.                                                                                 |
| Historique                      | Remplacer les comparaisons de projets entiers par des premières valeurs de champs et indices. Garder `ProjectHistoryManager` pour relier les raccourcis et l'état des boutons à la session visible.                                                 |
| Stockage                        | Séparer validation, adaptation et écriture. Isoler les dossiers V4 pour ne pas ouvrir ni réécrire les anciennes données.                                                                                                                            |
| Segmentation, traductions et IA | Isoler les appels derrière `services/providers`. Préparer les réponses avant leur application et vérifier la destination. Le local exige la capacité desktop et exclut le complément distant automatique.                                           |
| Styles                          | Les catalogues TypeScript centralisent les identifiants, valeurs initiales et métadonnées de contrôle. Ils alimentent déjà les préréglages. Distinguer les types, les valeurs, le calcul des surcharges, les images clés et la conversion de scène. |
| Rendu                           | Partager `nativeProject`, `nativeCaptions` et les conversions CSS. Garder le contrat Rust et les coordinateurs adaptés à chaque plateforme.                                                                                                         |
| Interface                       | Regrouper les sélecteurs partagés, les contrôles personnalisés et les modales par usage. Partager le calcul de disposition des clips. Distinguer espace disponible, présence du tactile, commandes tactiles et capacités natives.                   |
| Lots                            | Rassembler services et lecture CSV dans `services/batch`. Sérialiser les modifications d'un même fichier pour éviter qu'un lot remplace la révision ouverte.                                                                                        |
| Compatibilité                   | Seul le format V4 courant est pris en charge. Actualiser le tutoriel lors des changements de format. La migration V3 attend la stabilisation de la V4.                                                                                              |

## Temps, pistes et liens

```mermaid
flowchart LR
    J[Montage et JSON en ms] --> C[core/time.ts]
    S[Source et WBW en secondes] --> C
    C --> T[TimelineTime]
    C --> L[RelativeTime]
    C --> D[Duration]
    C --> O[SourceTime]
    T --> F[Grille rationnelle]
    D --> F
    F --> V[Scène et aperçu]
    F --> R[render/time.rs]
    R --> W[wgpu]
    R --> E[FFmpeg]
```

Les calculs communs utilisent des microsecondes entières, contrôlées par `Number.isSafeInteger`. Les
types distinguent position de montage, décalage local signé, durée et position dans la source. Pour
un média rogné, `relativeTo` retire l'origine du clip et `sourceAt` ajoute le point d'entrée du
média. `timelineAtSource` fait le trajet inverse. `wordTimeMs` additionne l'origine absolue et le
décalage d'un mot. Les temps des fournisseurs, des fichiers V4 et des interfaces natives conservent
leurs unités de transport. Les champs historiques restent numériques aux frontières, dont certaines
commandes natives à la milliseconde entière.

La cadence est une fraction. Par exemple, `29.97` sélectionne `30000/1001`. L'image n est calculée
depuis zéro en arrondissant une seule fois à la microseconde avec `BigInt` en TypeScript et `u128`
en Rust. `firstFrameAtOrAfter` respecte la même grille. Les durées de plages se cumulent avant
l'échantillonnage et FFmpeg reçoit le quotient. Les plages de rendu sont semi-ouvertes. Les
recherches interactives gardent leur convention historique aux bornes communes.

- L'ordre du tableau fait foi. Les identifiants de piste sont uniques dans le document. Les
  identifiants de clip sont uniques toutes pistes confondues. Un clip média référence un asset du
  document. La récitation exige une piste `Subtitle` unique, au moins une piste `Audio`, une `Video`
  et une `CustomClip`, éventuellement vides.
- Plusieurs pistes audio, vidéo et de texte peuvent être conservées. `translationTracks` produit une
  piste liée par édition dans l'ordre demandé, avec une référence au segment source et à son texte.
  Les plages et les temps restent sur leur propriétaire.
- La vue de timeline emploie les millisecondes. Les recherches incluent les deux bornes. À temps
  égal sur une piste triée, le dernier clip commencé et encore actif l'emporte. Sur une piste non
  triée, c'est le premier intervalle couvrant le temps. La durée vaut fin moins début. Une piste
  vide vaut zéro. Une image vidéo unique finissant à zéro couvre le montage. Les autres intervalles
  sans durée ne produisent pas de trame média.
- Une coupe partage une borne et conserve au moins 100 ms de chaque côté. Le côté gauche garde son
  identité. Le côté droit reçoit un identifiant distinct. Les plages de mots sont inclusives et les
  temps de mots WBW sont en secondes relatives au segment, recalées à droite. Une traduction
  complète héritée demande une relecture. Une fusion visuelle ne supprime aucun segment. Elle dépend
  de l'adjacence et, pour l'arabe, de la continuité du passage.
- `getSubtitleTrack()` sélectionne la source commune. `getRecitationTrack()` et
  `getSpeechTrack(project)` vérifient le type de piste avant l'édition. `getTrack(type, id)` permet
  d'écrire sur une piste déterminée et refuse une sélection ambiguë sans identifiant. Les listes de
  calques et les temps des images clés parcourent toutes les pistes personnalisées.
  `getCustomClipTrack()` réserve aux calques une piste distincte des lignes de texte libre.
- `getMediaTrack(type, id?)` vise un identifiant explicite, puis le choix du projet
  (`analysisTrackId` ou `videoTrackId`), puis la piste alimentée la plus proche du séparateur.
  L'analyse conserve les occurrences effectivement traitées. Le rendu parcourt toutes les pistes
  visibles ou audibles indépendamment de ce choix.

### Montage multipiste

Un intervalle sans sous-titre reste vide, y compris au début du projet. Les actions de montage, de
transcription et de segmentation conservent les temps des vrais clips.

Pour afficher une image pendant un sous-titre, déposez-la sur une piste vidéo et alignez ses bords
sur le segment avec le magnétisme.

`Timeline.svelte` partage l'échelle, le curseur et le défilement horizontal. Chaque volet conserve
son défilement vertical. Les en-têtes et les zones de dépôt utilisent le même ordre visuel, avec V1
juste au-dessus du séparateur et A1 juste au-dessous. Les lignes issues de `translationTracks()`
lisent les segments de la source Coran ou Minbar. Le document conserve seulement l'ordre et les
options de chaque édition. Le réglage temporel se fait sur la source.

`timelinePlacement.ts` convertit les coordonnées du pointeur dans le volet visé. Une fois le seuil
de déplacement atteint, `timelineEdits.ts` calcule le résultat projeté, y compris les fragments et
les nouvelles pistes. Les placements sont validés ensemble à la fin du geste. L'écrasement ne
concerne que les intervalles réellement déposés. L'insertion sans cible et le collage cherchent de
la place. Échap abandonne la projection.

`editor/media/mediaInsertion.ts` planifie les pistes et applique l'insertion. Le composant d'import
confie les sondes et décisions utilisateur à `addToEditorTimeline`. La combinaison des flux et
l'adaptation des dimensions forment une seule opération annulable. Le presse-papiers de la vue garde
l'identité du projet source. `editor/timeline/timelineClipboard.ts` prépare les données de copie et
`timelineEdits.ts` valide leur insertion.

`linkId` réunit les médias pour les gestes communs. `audioClipId` identifie séparément l'occurrence
dont dépend un segment. Les coupes utilisent `timelineClipSlices.ts` avec les règles de découpage du
type de projet. Le côté droit récupère ses propres références, timings relatifs et indications de
relecture. Une opération qui toucherait une piste verrouillée échoue avant publication. Le masquage
affecte la composition, le repli agit uniquement sur la hauteur. Voir aussi
[Rendu](video/rendering.md) et [Export](video/video-export.md).

Dans l'onglet vidéo, les boutons de montage restent utilisables au toucher. S bascule le magnétisme,
U lie ou délie les médias, Ctrl+K coupe la sélection, Ctrl+D la duplique. M pose un repère, Alt+← et
Alt+→ changent de point. I et O fixent les bornes d'export, Ctrl+Maj+X les réinitialise. En cas de
conflit, les raccourcis de montage s'appliquent dans la timeline, les raccourcis de l'éditeur
ailleurs. Le menu de chaque piste regroupe ses autres commandes.

## Ouverture et sauvegarde

`editor/session/openProject.ts` sépare l'ouverture interactive du chargement sans vue.
`beginProjectOpening` réserve la demande avant la première attente, y compris pour la relecture d'un
lot. `projectFile` reconstruit les styles depuis les catalogues TypeScript et les valeurs du
document avec [le format de styles V4](video/style-json.md). `loadEditorProject` complète les cibles
de traduction avant publication. Seule la demande la plus récente, encore dans son contexte de
départ, peut installer le projet. Un traitement de fond utilise `ProjectService.load` sans remplacer
le projet visible.

```mermaid
sequenceDiagram
    participant E as Éditeur ou lot
    participant S as ProjectService
    participant Q as ProjectStore
    participant F as ProjectCodec
    participant H as History
    participant D as ProjectFiles
    E->>S: load(id)
    S->>Q: load(id)
    Q->>D: Lire dans la file du fichier
    Q->>F: Décoder le JSON validé
    F-->>Q: Instance et session
    Q-->>E: Projet lié à la version chargée
    E->>S: save ou saveAndIndex
    S->>Q: save(project)
    Q->>F: Capturer la session et encoder
    Q->>Q: Figer le JSON et la révision avant toute attente
    Q->>Q: Vérifier la version ou l'absence de fichier à la création
    Q->>D: Écrire un temporaire et le renommer
    alt Succès
        D-->>Q: Fichier publié
        Q->>H: markSaved de la révision demandée
        Q-->>S: Actualisation de bibliothèque si demandée
    else Conflit ou erreur
        Q-->>E: Échec sans avancer le point de sauvegarde
    end
```

Les projets, médias privés, lots, caches QUA et copies d'export résident sous `v4/`. L'index
d'export est `v4/exports.json`. Un paquet `.qc` conserve son enveloppe native. La sauvegarde groupée
garde sa version externe 2 avec des projets internes de version 4. `ProjectService.save` enregistre
le document. `saveAndIndex` actualise également sa fiche dans la bibliothèque. Les instances de
`ProjectStore` partageant le même adaptateur `ProjectFiles` sérialisent les lectures, sauvegardes et
suppressions de chaque identifiant. Une instance nouvelle ne peut écraser un fichier existant. Une
suppression valide la nature du fichier et invalide les instances liées après le retrait. Une erreur
de nettoyage ultérieure ne ressuscite pas le fichier. La coordination reste locale à cet adaptateur
dans une WebView. Le renommage protège le remplacement d'un fichier, sans transaction globale sur
les médias ni verrou entre processus.

## Découpage et annulation

```mermaid
sequenceDiagram
    participant E as WordsSelector ou timeline
    participant T as SubtitleSplitTrack
    participant F as SubtitleSplitService
    participant H as History
    E->>T: splitSubtitle(id, timeMs)
    T->>H: Relever révision et compteur de mutations
    T->>F: Préparer le verset et les deux plages WBW
    F-->>T: Proposer les deux parties et les textes
    T->>T: Vérifier session, révision, mutation et clip
    alt Réponse valide
        T->>H: track avec dissociation, coupe et traductions
        E->>H: undo puis redo
        H-->>E: Échanger les valeurs et indices modifiés
    else Réponse obsolète
        T-->>E: false sans modification
    end
```

La [séquence de segmentation asynchrone](providers.md) précise l'annulation, la progression et la
différence entre le traitement de l'éditeur et les lots.

## Export vidéo

```mermaid
sequenceDiagram
    participant E as Éditeur ou lot
    participant X as Exporter
    participant Q as ExportQueue
    participant S as ExportService
    participant W as ExporterWorkspace
    participant R as Scène partagée
    participant N as Rust et wgpu
    E->>X: Demande avec plages et destination
    X->>X: Figer la révision et les réglages
    X->>Q: Inscrire le travail
    Q->>N: Réserver les sources et la destination
    Q->>S: Publier la copie V4 puis l'index
    Q->>W: Fenêtre desktop ou iframe Android
    W->>S: Relire la copie par exportId
    W->>R: Préparer médias, styles et sous-titres
    R-->>W: Données de scène
    W->>N: render_project
    loop Pendant le rendu
        W->>N: render_progress ou cancel_export
        N-->>W: Avancement
    end
    N->>N: Libérer les chemins après le dernier lecteur
    W-->>S: Résultat ou erreur
```

Le projet source reste modifiable, y compris le retrait d'un clip. L'application protège les
fichiers nécessaires aux travaux en attente et en cours. Les modifications externes restent
possibles. Le [guide d'export](video/video-export.md) détaille les réservations, la reprise de
l'index et les responsabilités de `exports/` et `render/`.

## Projets réels et type de test

La nature fictive `test-talk` réside entièrement dans `tests/server/lib/core/talk.ts`. Elle comporte
du texte libre et une citation sur deux pistes distinctes, deux pistes vidéo, deux pistes audio et
des traductions liées. Elle n'instancie ni `Project`, ni `SubtitleTrack`. `ProjectSession.spec.ts`
utilise une traduction simulée, une coupe, des sélecteurs, une modification audio et Undo/Redo.
`ProjectFile.spec.ts` utilise ensuite le vrai adaptateur `platform/atomicWrite.ts` avec les seules
primitives de fichiers et de chemins simulées, y compris la protection contre une suppression par un
autre type.

Pour accueillir un nouveau type, définir ses données et sa validation privée dans un `ProjectCodec`
voisin de `editor/session/projectFile.ts`. Choisir son répertoire ou partager une instance
`ProjectFiles` et sélectionner le codec d'après `kind` à l'ouverture. Garder la catégorie
utilisateur `detail.projectType` indépendante. Les sélecteurs, le stockage et l'historique demeurent
communs. Les clips libres du test utilisent `CustomClip`. Un nouveau type de piste natif demanderait
d'étendre l'union et la validation de `core/tracks.ts`.

Les projets réels partagent le codec de l'éditeur et les services de la bibliothèque. Le module
`render/speechCaptions.ts` projette les segments de parole vers la même scène native que la
récitation. Les [contrats de fournisseurs](providers.md) et les
[tests de bout en bout](speech/minbar-v4.md) documentent la séparation des deux parcours.
