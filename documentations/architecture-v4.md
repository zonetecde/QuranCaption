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
        save(snapshot, write)
    }
    class History {
        revision
        mutation
        dirty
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
    S --> F[editor/projectFile]
    S --> P[Adaptateurs de fournisseurs]
    S --> FS[platform/atomicWrite]
    A --> C[core TypeScript]
    F --> C
    F --> M[Classes réactives]
    M --> C
    M --> G[globalState et modales]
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

Le sens des flèches indique la dépendance. Le cycle entre classes réactives et état global
figure sur le diagramme car il subsiste. `npm run check` lance `scripts/check-architecture.js`
avant Svelte. Il extrait les imports TypeScript et les scripts Svelte, refuse les imports
sortants du cœur et les cycles qui l'incluent. Il interdit les accès directs à `globalState`
dans le cœur, la scène et la résolution de styles, ainsi que les imports directs de composants,
routes ou runes par ces modules de rendu. Il compte aussi les autres cycles, types et imports
différés inclus. Ce contrôle statique ne démontre pas l'absence de dépendances transitives
dans les classes réactives.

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
- `assertRenderableTracks` refuse une piste supplémentaire non vide avant la conversion du
  calendrier vidéo. Le moteur et plusieurs commandes d'édition lisent toujours la première
  piste du type demandé. Un rendu ou un éditeur multipiste complet reste à réaliser.

## Ouverture et sauvegarde

```mermaid
sequenceDiagram
    participant E as Éditeur ou lot
    participant S as ProjectService
    participant F as Codec V4
    participant H as ProjectSession
    participant D as Stockage
    E->>S: load(id)
    S->>D: Attendre les écritures et lire le JSON
    S->>F: readProjectFile puis decodeProject
    F-->>E: Projet réactif et préférences
    E->>H: getProjectSession(project)
    E->>S: save(project)
    S->>F: encodeProject et validation
    S->>H: save(JSON, write)
    H->>S: Publication ordonnée par identifiant
    S->>S: Comparer la version chargée à la version courante
    S->>D: Écrire un temporaire puis le renommer
    alt Écriture réussie
        D-->>H: Succès
        H->>H: markSaved de la révision demandée
    else Conflit ou erreur
        S-->>E: Échec, conserver le document ouvert
    end
```

Les projets, médias privés, lots, caches QUA et copies d'export résident sous `v4/`.
L'index d'export est `v4/exports.json`. Un paquet `.qc` conserve son enveloppe native.
La sauvegarde groupée garde sa version externe 2 avec des projets internes de version 4.
Les instances du même identifiant partagent une file dans la WebView. La suppression invalide
les instances chargées. Le contrôle de version ne couvre pas deux processus indépendants.
Le remplacement par renommage doit encore être qualifié sur les systèmes de fichiers cibles.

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

Le test `tests/server/lib/core/ProjectSession.spec.ts` exerce une deuxième nature fictive,
une citation et du texte libre dans deux sessions, avec sauvegarde mémoire et fournisseur simulé.
Les différences observées avec la branche Minbar sont détaillées dans [providers.md](providers.md).
Avant d'ajouter un écran, spécialiser le contrat de segments dans `core/document.ts`, fournir
l'adaptateur de texte et d'ancres à côté de `editor/projectFile.ts`, puis adapter la sélection des
cibles et `render/nativeCaptions.ts`. Le codec applicatif, l'accès direct à la piste de récitation
et plusieurs services d'édition restent spécifiques au Coran. Le test du document générique
ne qualifie pas encore un deuxième éditeur complet.
