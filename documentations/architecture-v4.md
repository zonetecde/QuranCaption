# Architecture TypeScript de Quran Caption V4

[Suivi et preuves](v4-suivi.md) · [Historique](history.md) · [Fournisseurs](providers.md) · [Styles](style-json.md) · [Rendu](rendering.md) · [Export](video-export.md)

## Modèle en mémoire

Le montage, l'état des commandes et l'interface ont trois propriétaires distincts.
Dans l'éditeur, `getProjectSession(project)` associe chaque instance à une session via une
`WeakMap`. Le document de cette session partage `detail` et `content` avec le projet réactif.
Il n'existe donc qu'une version mutable des clips. Deux instances portant le même identifiant
ont chacune leur historique. Les tests Node emploient directement des objets TypeScript.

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
    Clip <|-- SubtitleClip
    Clip <|-- AssetClip
    SubtitleClip --> VerseTranslation : par édition
    Project ..> ProjectFile : encodeProject
```

`ProjectFile` décrit le JSON de stockage. La nature `kind` vaut `recitation` dans l'application.
La catégorie éditable `detail.projectType` est indépendante. L'adaptateur `editor/projectFile.ts`
traduit le discriminant `quran-verse` en clip réactif de récitation. Une citation peut porter ce
même discriminant dans un projet d'une autre nature. Les noms des constructeurs et les clés du
registre restent internes. Les composants et les commandes de récitation utilisent encore les
classes Svelte de `classes/`.

Les préférences de réouverture sont sérialisées à part. La sélection, le focus de saisie,
les renvois vers des clips, les gestes et l'état de lecture ne forment pas le montage.
Les commandes de plage d'export observent le sous-objet `export`. L'historique conserve aussi
certains effets explicites, par exemple le choix d'un préréglage. Un changement de zoom ou
d'onglet n'ajoute pas d'entrée.

## Dépendances

```mermaid
flowchart TD
    UI[Éditeur et lots] --> H[ProjectHistoryManager]
    UI --> S[Services de projet et de traitement]
    UI --> R[Scène native]
    H --> A[editor/projectSession]
    S --> A
    S --> L[editor/translationEdits]
    L --> A
    L --> M
    S --> D[core/ProjectStore]
    S --> F[editor/projectFile]
    S --> P[Adaptateurs de fournisseurs]
    S --> FS[platform/atomicWrite]
    A --> C[core TypeScript]
    F --> C
    F --> M[Classes réactives]
    M --> C
    M --> G[globalState et modales]
    G -. types et chargement à la demande .-> M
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

Les flèches indiquent les dépendances. Les opérations sur les données prennent leur projet
en paramètre. Les raccourcis, la pose des modales et les gestes d'édition conservent l'accès
à l'éditeur actif. Des méthodes de classes réactives portent encore des interactions d'interface.
Les imports de types et l'ouverture différée des outils sont représentés en pointillé.

`npm run check` lance `scripts/check-architecture.js`. Le premier graphe couvre les imports
statiques, différés et de types de TS, JS et des scripts Svelte résolus localement. Le second
utilise l'AST TypeScript pour retenir les liens statiques à l'exécution. Un cycle statique entre
modules fait échouer le contrôle. Une référence récursive d'un composant Svelte est admise.
Le cœur refuse aussi les cycles du premier graphe, les dépendances externes et les API du
navigateur. La scène et les résolveurs de style contrôlés excluent les lectures directes de
`globalState` et les imports directs de composants, routes ou runes. Les services IA et les commandes de traduction
excluent les accès directs à `globalState` et `ProjectHistoryManager`. Les liens indirects
via les classes de récitation existent toujours.

| Domaine | Choix et raison |
| --- | --- |
| Montage | Extraire les règles de temps, de sélection de plans et de coupe dans `core`. Garder les objets réactifs pour ne pas casser les liaisons et références de l'éditeur. |
| Historique | Remplacer les comparaisons de projets entiers par des premières valeurs de champs et indices. Garder `ProjectHistoryManager` pour relier les raccourcis et l'état des boutons à la session visible. |
| Stockage | Séparer validation, adaptation et écriture. Isoler les dossiers V4 pour ne pas ouvrir ni réécrire les anciennes données. |
| Segmentation, traductions et IA | Isoler les appels derrière `services/providers`. Préparer les réponses avant leur application et vérifier la destination. Le local exige la capacité desktop et exclut le complément distant automatique. |
| Styles | Conserver les catalogues JSON, leurs identifiants, traductions et métadonnées de contrôle. Ils alimentent déjà les préréglages. Distinguer les types, les valeurs, le calcul des surcharges, les images clés et la conversion de scène. |
| Rendu | Partager `nativeProject`, `nativeCaptions` et les conversions CSS. Garder le contrat Rust et les coordinateurs adaptés à chaque plateforme. |
| Interface | Regrouper les sélecteurs partagés, les contrôles personnalisés et les modales par usage. Partager le calcul de disposition des clips. Distinguer espace disponible, présence du tactile, commandes tactiles et capacités natives. |
| Lots | Rassembler services et lecture CSV dans `services/batch`. Sérialiser les modifications d'un même fichier pour éviter qu'un lot remplace la révision ouverte. |
| Compatibilité | Conserver les références et les routines historiques existantes. Aucune conversion V3 vers V4. Le tutoriel livré est une donnée exemple V4. |

## Temps, pistes et liens

- L'ordre du tableau fait foi. Les identifiants de piste sont uniques dans le document.
  Les identifiants de clip sont uniques toutes pistes confondues. Un clip média référence
  un asset du document. La récitation exige une piste `Subtitle` unique, au moins une piste
  `Audio`, une `Video` et une `CustomClip`, éventuellement vides.
- Plusieurs pistes audio, vidéo et de texte peuvent être conservées. `translationTracks`
  produit une piste liée par édition dans l'ordre demandé, avec une référence au segment
  source et à son texte. Les plages et les temps restent sur leur propriétaire.
- La timeline emploie les millisecondes. Les recherches incluent les deux bornes. À temps
  égal sur une piste triée, le dernier clip commencé et encore actif l'emporte. Sur une
  piste non triée, c'est le premier intervalle couvrant le temps. La durée vaut fin moins
  début. Une piste vide vaut zéro. Une image vidéo unique finissant à zéro couvre le montage.
  Les autres intervalles sans durée ne produisent pas de trame média.
- Une coupe partage une borne et conserve au moins 100 ms de chaque côté. Le côté gauche
  garde son identité. Le côté droit reçoit un identifiant distinct. Les plages de mots sont
  inclusives et les temps de mots WBW sont en secondes relatives au segment, recalées à droite.
  Une traduction complète héritée demande une relecture. Une fusion visuelle ne supprime
  aucun segment. Elle dépend de l'adjacence et, pour l'arabe, de la continuité du passage.
- `getRecitationTrack()` vérifie l'unicité de la source Quran. `getTrack(type, id)`
  permet d'écrire sur une piste déterminée et refuse une sélection ambiguë sans identifiant.
  Les listes de calques et les temps des images clés parcourent toutes les pistes personnalisées.
  L'éditeur garde la première piste personnalisée comme destination principale de ses outils
  historiques. Les routines V2 utilisent les pistes du montage unique qu'elles construisent.
- `getMediaTrack(type, id?)` permet de viser une source d'analyse, indépendamment de la
  rangée de chevauchement. Sans identifiant, `renderTrack` choisit l'unique piste alimentée,
  ou la première si toutes sont vides. `assertRenderableTracks` empêche un export partiel si
  plusieurs pistes du même type sont alimentées. Le mixage multipiste reste hors périmètre.

## Ouverture et sauvegarde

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

Les projets, médias privés, lots, caches QUA et copies d'export résident sous `v4/`.
L'index d'export est `v4/exports.json`. Un paquet `.qc` conserve son enveloppe native.
La sauvegarde groupée garde sa version externe 2 avec des projets internes de version 4.
`ProjectService.save` enregistre le document. `saveAndIndex` actualise également sa fiche dans
la bibliothèque. Les instances de `ProjectStore` partageant le même adaptateur `ProjectFiles`
sérialisent les lectures, sauvegardes et suppressions de chaque identifiant. Une instance
nouvelle ne peut écraser un fichier existant. Une suppression valide la nature du fichier
et invalide les instances liées après le retrait. Une erreur de nettoyage ultérieure ne
ressuscite pas le fichier. La coordination reste locale à cet adaptateur dans une WebView.
Le renommage protège le remplacement d'un fichier, sans transaction globale sur les médias
ni verrou entre processus.

## Découpage et annulation

```mermaid
sequenceDiagram
    participant E as WordsSelector ou timeline
    participant T as SubtitleSplitTrack
    participant F as SubtitleSplitService
    participant H as History
    E->>T: splitSubtitle(id)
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

La [séquence de segmentation asynchrone](providers.md) précise l'annulation, la progression
et la différence entre le traitement de l'éditeur et les lots.

## Export vidéo

```mermaid
sequenceDiagram
    participant E as Éditeur ou lot
    participant X as Exporter
    participant Q as ExportService
    participant W as ExporterWorkspace
    participant R as Scène partagée
    participant N as Rust et wgpu
    E->>X: Demande avec plages et destination
    X->>X: Figer la révision et les réglages
    X->>Q: Enregistrer la copie V4 et le travail
    Q->>W: Fenêtre desktop ou iframe Android
    W->>Q: Relire la copie par exportId
    W->>R: Préparer médias, styles et sous-titres
    R-->>W: Données de scène
    W->>N: render_project
    loop Pendant le rendu
        W->>N: render_progress ou cancel_export
        N-->>W: Avancement
    end
    W-->>Q: Résultat ou erreur
```

Les médias restent référencés par chemin. L'édition du document source est indépendante,
la suppression physique d'un fichier source pendant l'encodage reste un risque.

## Frontière de la prochaine intégration

La seconde nature `test-talk` réside entièrement dans `tests/server/lib/core/talk.ts`.
Elle comporte du texte libre et une citation sur deux pistes distinctes, deux pistes vidéo,
deux pistes audio et des traductions liées. Elle n'instancie ni `Project`, ni `SubtitleTrack`.
`ProjectSession.spec.ts` utilise une traduction simulée, une coupe, des sélecteurs, une
modification audio et Undo/Redo. `ProjectFile.spec.ts` utilise ensuite le vrai adaptateur
`platform/atomicWrite` avec les seules primitives de fichiers et de chemins simulées,
y compris la protection contre une suppression par un autre type.

Pour accueillir un nouveau type, définir ses données et sa validation privée dans un
`ProjectCodec` voisin de `editor/projectFile.ts`. Choisir son répertoire ou partager une
instance `ProjectFiles` et sélectionner le codec d'après `kind` à l'ouverture. Garder la
catégorie utilisateur `detail.projectType` indépendante. Les sélecteurs, le stockage et
l'historique demeurent communs. Les clips libres du test utilisent `CustomClip`. Un nouveau
type de piste natif demanderait d'étendre l'union et la validation de `core/tracks.ts`.

Le routage de bibliothèque livré, les cinq onglets et le calcul des lignes de
`render/nativeCaptions.ts` ciblent la récitation. Le prochain éditeur devra fournir ses
propres commandes de transcription et d'ancres, ses cibles de style et une projection vers
la scène. Les [contrats de fournisseurs](providers.md) décrivent ces différences. Le test
de réutilisation ne mesure ni la mise en page de ces futurs segments ni leur rendu final.
