# Architecture du moteur V4

Les [diagrammes de composants, de classes et de séquence](moteurs-et-revue.md) complètent les
limites ci-dessous. Le [format de projet](format-projet.md) fixe les noms sur disque.

## Dépendances et propriétaires

Ces frontières décrivent les responsabilités du code. Au jalon 01, créer les cibles de build
nécessaires au démarrage et aux tests du socle, puis extraire une cible quand un appelant ou un test
a besoin de cette frontière.

| Responsabilité         | Dépend de                      | Propriété, sortie                                                                                                                                             |
| ---------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| document               | STL                            | Valeurs de projet, identifiants stables, validation des références et des intervalles. Aucune fenêtre ni lecture disque.                                      |
| edition                | document                       | Session propriétaire du document courant, commandes et révisions. Un seul écrivain, sur le fil UI.                                                            |
| corpus                 | document                       | Résout une référence dans une lecture, fournit mots, glyphes, référence de traduction et provenance. Le téléchargement appartient à l’adaptateur fournisseur. |
| media                  | document                       | Sonde les flux et résout un AssetId en lecteur seekable. Vignettes et enveloppes audio sont régénérables.                                                     |
| composition            | document résolu, media         | Évalue l’instantané immuable, produit les plans d’image et audio, puis rasterise et mixe pour le moniteur ou l’export.                                        |
| sortie                 | composition                    | Horloge d’export, encodage, multiplexage et cycle de vie du fichier produit.                                                                                  |
| stockage / plateformes | document, contrats applicatifs | JSON versionné, fichiers privés, sélection de sources, publication et partage.                                                                                |
| presentation           | edition, services applicatifs  | Modèles Qt sur fil GUI, notifications de changements et actions. QML ne calcule aucun timing de rendu.                                                        |
| application            | tous                           | Construit les implémentations et les injecte. Les services n’accèdent pas à une session globale.                                                              |

## Contrats par jalon

- **ProjectDocument** démarre en 01 Socle avec `schemaVersion = 1`, UUID, révision, titre, parcours
  d’ouverture et canevas. En récitation, `quranTrackId` désigne la piste réservée créée avec le projet.
  En 02 Preuve média, `Asset` contient UUID, chemin
  relatif privé, empreinte et flux. Un clip porte son UUID, sa piste, son intervalle projet
  `[inUs,outUs)` et, selon son type, la position source et le flux média ou le texte libre. Les
  jalons suivants activent les formes du [contrat v1](format-projet.md#vocabulaire-json) au moment
  où chaque capacité est livrée.
- **Fragment** contient lecture, sourate et aya (numérotation du corpus), indices de mots 0-based
  inclusifs et version de corpus. Les glyphes d’une police paginée ne servent jamais d’identifiant
  de mot. Distinguer fragment, texte libre et formule prédéfinie. Étendre par timings de mots,
  éditions, groupes visuels, provenance et états de revue.
- **EditSession.execute(command, expectedRevision)** retourne la révision et les IDs modifiés ou une
  erreur typée (référence absente, bornes invalides, conflit). `ImportMedia` inscrit la source
  préparée au chutier. `PlaceMedia` crée les occurrences sélectionnées et, si les deux flux A/V sont
  placés ensemble, leur lien dans la même transaction. Hifz prépare une seule commande pour répéter
  les occurrences audio et textuelles sur les pistes ciblées. `PlaceFragment` refuse un fragment
  vide ou hors durée en 03 Récitation. `MoveBoundary` enregistre les deux voisins et traductions
  affectées. Construire et valider le changement complet avant publication. Mémoriser les valeurs
  avant/après, annuler/rétablir par ID, vider la branche de rétablissement après une nouvelle
  action. Un glisser a un état transitoire et une seule commande au relâchement. Undo/redo publient
  eux aussi une nouvelle révision monotone.
- **Session de lecture** possède position, lecture/pause, sélection, zoom et espace actif. Ce sont
  des états de vue. Les bornes Entrée/Sortie de séquence et le début du prochain sous-titre par
  piste ont aussi cette portée. Les bornes d’un clip ajouté et la plage capturée lors de la mise en
  file d’un rendu sont des valeurs distinctes. Une réponse d’aligneur porte revision et IDs sources.
  Après modification concurrente, proposer revue/recalcul avant application en une commande.
- **AssetImporter.import(source, stop)** copie en privé, calcule l’empreinte, sonde la copie et
  vérifie la lecture d’au moins un flux pris en charge. La vérification décode un bloc PCM pour
  l’audio, une image de présentation pour la vidéo et le raster pour une image fixe. Un autre flux
  illisible est signalé et reste exclu des flux montables. Accepter une photo, une vidéo muette ou
  un fichier audio seul. Annulation ou rejet supprime le temporaire. Promouvoir la ressource avant
  de référencer son fichier dans un document durable. Garder les blobs encore nécessaires à
  l’historique, aux exports actifs et à la génération précédente.
- **Composition.evaluate(snapshot,t)** renvoie un FramePlan ordonné.
  **Rasterizer.draw(plan,target)** emploie la même composition pour le moniteur et le job.
  **Encoder** accepte format, cadence et PTS négociés, consomme image ou surface, retourne paquets
  ou erreur et possède une phase de drain. Cette frontière sépare logiciel de matériel. Les
  implémentations de **FileAccess** offrent sélection, ouverture en lecture et publication avec
  résultat (localisateur durable ou échec). Android peut fournir un descripteur sans accès direct à
  une position. L’import en fait une copie privée et le moteur lit cette copie avec les mêmes
  lecteurs sur chaque plateforme.
- **ProjectRepository.load(id)/save(snapshot)** valide puis rend une valeur ou une erreur structurée
  incluant le champ en cause. Dès 02 Preuve média,
  **ExportJob.start(snapshot,range,preset,destination)** possède les ressources jusqu’à un seul
  résultat final. Interroger les capacités avant d’accepter le job. QML appelle des méthodes de
  contrôleur, observe ClipListModel (id, piste, in/out, référence, état), AssetListModel et JobModel
  (phase, fraction facultative, erreur, destination). Les workers passent des valeurs immuables par
  signaux en file. Aucun QObject graphique partagé entre threads.

## Un document pour la récitation et la parole

Le manifeste v1 enregistre `initialWorkflow = recitation | captionVideo` comme préférence
d’ouverture. La validation autorise les deux types de sous-titres dans un projet dès 03
Récitation. En l’absence de ce champ, ouvrir les outils de récitation et conserver tous les clips.

`SubtitleClip {id, inUs, outUs, styleId, content, translations[]}` partage sélection, rognage,
styles et commandes. Son contenu est une union discriminée : `FreeText {text, language}` accepte la
saisie Unicode ; `QuranFragment {reading, surah, ayah, firstWord, lastWord, corpusVersion}` désigne
la plage canonique. Une interruption d’affichage est un intervalle sans clip sur la piste. La revue
peut signaler une absence à vérifier ou un silence déjà confirmé. `presetFormula` résout une formule
versionnée sans référence d’āya. L’introduction audio utilise des occurrences média ordinaires et
décale les éléments concernés par une commande réversible. Pour un extrait publié, conserver
édition, version, aya de correspondance et bornes dans les unités de cette édition ; pour une
traduction libre, conserver texte, langue et provenance. Changer la police ou les bornes temporelles
ne modifie aucun contenu. Après scission, rattacher uniquement le clip sélectionné ; conserver son
ID, ses temps et son style. L’inverse de la commande restaure le texte libre original et ses
traductions. Une citation ordinaire peut annoter une plage de texte libre sans acquérir de référence
coranique.

En amont du rendu, le constructeur de snapshot transforme les clips en **ResolvedSubtitle** (temps,
runs de texte, direction, police et style). Pour FreeText il utilise directement le texte. Il ouvre
le fournisseur de corpus à la première référence coranique seulement, résout mots et traduction puis
fige les runs et leurs versions pour le job. Le paquet d’installation du jalon 03 fournit au moins
les données et polices versionnées nécessaires à la recette hors ligne, avec les droits de
redistribution vérifiés. Le manifeste du corpus ou de l’édition expose sa version et le résolveur
vérifie celle que le projet a épinglée. Invalider les résultats affectés par une modification
d’édition, de lecture ou de plage. Une référence requise encore non résolue indique l’ID du clip et
bloque la sortie de la plage affectée. Composition et export consomment les mêmes valeurs résolues
sans dépendance au corpus. L’ouverture, le seek et l’export d’un projet dont tous les sous-titres
sont libres doivent réussir avec le fournisseur de corpus désactivé.

La continuité visuelle est une règle de composition persistée par projet, indépendante pour l’arabe
et chaque édition de traduction. Par défaut, le moteur prolonge l’affichage du même contenu sur deux
clips adjacents compatibles. Comparer le texte logique résolu, la cible et la présentation
effective. Une rupture temporelle ou un changement visible de style clôt le groupe. Le mode « Même
passage continu » peut assembler les unités contiguës, non dupliquées et compatibles d’une même
occurrence de verset. Une exception de groupe explicite suit les mêmes contraintes de cohérence.
L’évaluation conserve le clip, le mot actif et ses temps à chaque PTS. Les sorties de texte standard
restent fondées sur les clips éditables.

Pour Hifz, construire un plan unique de répétitions, groupes, pauses et décalage d’aval. À chaque
répétition correspondent des occurrences audio et textuelles avec de nouveaux IDs et les mêmes
références, corrections, éditions et temps de mots relatifs aux portions répétées. Réutiliser les
sources, laisser les pauses vides et valider avant tout changement les pistes verrouillées,
collisions et liens A/V concernés. Prévisualiser l’ordre et la durée totale. Après application, les
clips restent éditables et l’annulation rétablit l’ensemble en une transaction.

**Garder uniquement la sélection** conserve la plage `[entrée,sortie)` sur toutes les pistes de la
séquence. Appliquer les règles de coupe existantes aux clips qui traversent les bornes, retirer les
clips et repères extérieurs et recaler les temps conservés en soustrayant l’entrée. Les vides
intérieurs, les écarts entre pistes et les décalages source de la partie gardée restent cohérents.
Les médias source restent dans le chutier. Valider le plan complet avant de modifier le projet. Si
une piste verrouillée est affectée ou qu’un fragment coranique demande une décision sur sa frontière
de mots, afficher la cause et garder le montage intact jusqu’à résolution. Une commande d’historique
couvre toute l’opération.

En 05 Assistance, transcription, correction, traduction et détection renvoient des **propositions**
(révision de départ, identités et empreintes des sources, intervalle, valeur proposée, provenance,
éventuelle incertitude). Le fil UI permet d’écouter, de corriger ou de refuser par ligne.
L’acceptation regroupe les lignes interdépendantes. Revalider références, source et absence de
conflit à l’application. Une seule transaction applique le sous-ensemble accepté. Une annulation, un
résultat périmé ou un refus laissent les clips intacts.

## Temps

Le moteur représente le temps en microsecondes sur un `int64` signé et les intervalles en
`[début,fin)`. Les positions projet et les décalages source persistés sont non négatifs. Pour
l’image `n` à cadence `p/q`, évaluer l’instant projet `début + floor(n × q × 1 000 000 / p)`.
Émettre tant que cet instant précède la fin. Pour une frontière audio `t` mesurée depuis l’origine
de la grille audio utilisée, prendre `ceil(t × fréquence / 1 000 000)`. Utiliser la même grille pour
les plages adjacentes et affecter l’échantillon de frontière à droite. En export discontinu, la
grille de sortie est commune à toutes les plages. Appliquer la vitesse rationnelle au décalage
depuis le début du clip puis ajouter `sourceInUs`. Une boucle utilise le modulo de la durée source
positive disponible après trim. La vidéo VFR choisit l’image dont l’intervalle de présentation
contient l’instant source, après recherche de l’image clé antérieure et décodage. En aperçu, les
échantillons effectivement joués déterminent la position. Sans audio, utiliser un compteur monotone.
Un seek vide les files et incrémente une génération pour ignorer les retours périmés. L’export
avance par indices absolus, indépendamment du temps mural. À la jonction exacte le nouveau clip est
actif. Les étiquettes de timecode arrondies sont uniquement affichées.

## Stockage et reprise

Répertoire privé par UUID, document JSON UTF-8, sous-dossier assets, cache évictable externe. Le
[contrat v1](format-projet.md) fixe le manifeste minimal et les clés activées par les jalons
suivants. Séparer préférences, clés fournisseur et état du projet. À l’ouverture, prendre un verrou
d’écriture, valider version, liens et unicité des IDs. Ouvrir une seconde instance en lecture seule.
Ressource manquante : emplacement réservé, relier par empreinte, bloquer les exports affectés.

Le jalon 01 Socle vérifie la sauvegarde atomique et la récupération après interruption. Le jalon 02
Preuve média vérifie la réouverture du montage avant le premier export. Le jalon 06 Échange de
projets V4 couvre la relocalisation des ressources et la copie entre appareils. Sauvegarder
manuellement ou automatiquement après commande validée, avec un regroupement court (cible 1 s), ou
immédiatement à la suspension si possible. Un écrivain sérialise les instantanés en ordre de
révision. Écrire dans le même volume, synchroniser puis remplacer atomiquement le manifeste en
gardant la précédente version valide. Marquer enregistré seulement après succès pour la révision
écrite. Une panne peut perdre les gestes depuis le dernier checkpoint. Au redémarrage comparer
manifeste et sauvegarde validés, proposer date et révision récupérables, ignorer le temporaire
incomplet. Échec disque plein conserve l’état sale. Ne nettoyer les orphelins qu’après validation
d’un manifeste récupérable. Si la version est inconnue, préserver le fichier et expliquer la version
requise.

## Plateformes

Binaire desktop et paquet Android utilisent le même document, la même horloge et le même
ordonnanceur. Sur Android isoler URI, audio focus, interruption d’activité, stockage et notification
de traitement. Un futur port iOS remplace les adaptateurs par document picker et URL à accès limité,
partage système et session audio avec interruptions. Prototyper accès après relance, suspension
durant export, VideoToolbox/Metal et distribution des codecs sur appareil signé. Reprise depuis le
projet durable, job interrompu à relancer.
[Document picker Apple](https://developer.apple.com/documentation/uikit/providing-access-to-directories)

## Cas de frontière qui engagent les implémentations

**Horloge.** La sonde conserve la base de temps rationnelle et les PTS originaux du média, ainsi que
l’écart d’origine de ses flux audio et vidéo. `sourceInUs` est relatif au début présentable du flux
choisi. Au premier dépôt A/V, le flux sélectionné qui commence le plus tôt s’aligne au curseur, puis
les autres occurrences conservent leur décalage de présentation d’origine. Pour une saisie ou un PTS
converti en microsecondes, arrondir au plus proche et résoudre l’égalité vers l’instant ultérieur.
Une durée provient de la différence de deux positions absolues arrondies. Au montage l’aimantation
reste une opération explicite de la session. À l’export CFR le plancher spécifié plus haut
s’applique à l’évaluation de chaque image. Utiliser un intermédiaire élargi ou une routine de
changement de base qui signale les dépassements.

Exemple à 30000/1001 : les instants des images 0, 1, 2 valent 0, 33 366 et 66 733 µs. L’image 30 000
commence à 1 001 000 000 µs. Ajouter 33 366 µs à chaque pas introduirait 20 ms de dérive sur cette
séquence. À 48 kHz, la coupe à 1 001 000 µs est l’échantillon 48 048. Le fragment gauche finit juste
avant la coupe, le droit commence à la coupe. En export SRT/VTT, arrondir chaque borne commune une
seule fois à la milliseconde la plus proche ; signaler deux bornes devenues identiques. Une table de
plages exportées convertit le temps de sortie en temps de projet pour l’audio et la vidéo, y compris
si plusieurs silences sont retirés. Vérifier la dernière image et le délai d’encodeur après
démultiplexage.

**Lecture et lots asynchrones.** Émettre les échantillons mixés et rééchantillonnés à la fréquence
du périphérique, corriger la latence de sortie mesurable. Un underrun suspend/recalibre la lecture.
Un seek incrémente sa génération avant de purger son et image. Pour la segmentation,
`AlignmentProvider::start` reçoit le chemin du mix WAV. Chaque fournisseur publie sa progression,
puis une erreur ou une liste de références avec leurs bornes en microsecondes. Le choix du moteur
appartient à l’utilisateur. Le projet, les calculs de temps et les règles de coupe restent des types concrets.

**Segmentation de la piste Qur’an.** L’éditeur fige le projet au lancement. Le mix temporaire
commence à zéro sur la timeline pour conserver les décalages et les intervalles vides. Les
fournisseurs rendent des références de mots ou de formules. Le texte présenté à la relecture
provient du corpus embarqué. Une piste verrouillée ou une révision devenue obsolète empêche
l’application du lot entier. En cas de chevauchement, la relecture indique combien de clips
existants seront remplacés et demande un accord explicite. L’historique enregistre une seule opération.

Les indices de mots fournis par un moteur sont convertis en unités du fragment. Chaque
entrée de `words` conserve son début et sa fin en microsecondes à partir du début du clip.
Un temps absent reste inconnu. Le texte arabe provient toujours du corpus ou du catalogue
de formules, y compris pour les mots affichés au survol. Le score facultatif `confidence`
est conservé. Un score inférieur ou égal à 0,75 déclenche `lowConfidence` (jaune).
Une couverture incomplète ou un verset isolé incohérent a priorité (rouge). Deux passages
suivis et distincts peuvent provenir d’extraits intentionnels. Le passage de la tête de lecture
sur un clip signalé le retire de la liste de relecture et laisse un liseré de sa couleur.
Les IDs visités sont mémorisés localement par projet, hors de l’historique de montage. Valider un clip retire son
motif de relecture dans la même opération d’historique que sa correction.

```mermaid
classDiagram
    SegmentationPanel --> SegmentationJob
    SegmentationJob --> TimelineWav : mixage
    SegmentationJob --> AlignmentProvider : reconnaissance
    AlignmentProvider <|-- CloudAligner
    AlignmentProvider <|-- LocalAligner
    AlignmentProvider <|-- AndroidAligner
    SegmentationJob --> AlignmentProposal : relecture
    AlignmentProposal --> EditSession : application
```

Le service de QUD Technologies reçoit le mix après l’action explicite de l’utilisateur.
Le moteur local de bureau installe son environnement privé au premier usage. Les modèles
restent dans le cache de l’appareil, hors du projet et de la distribution de Quran Caption.
Sur Android ARM64 et x86_64, le port Rust de Hussein charge le moteur natif à la demande et télécharge
ses modèles lors de la première utilisation locale.

**Édition ou simple recalage.** `MoveBoundary` temporel préserve la traduction validée et les
indices de mots. Si le début est rogné, recalculer la position relative des mots restés en place.
Signaler les temps de mots qui sortent du clip et retirer ces temps de l’alignement actif dans la
même commande. L’annulation les restaure. `RepartitionWords` exige deux segments adjacents de la
même āya et des temps cohérents. Afficher l’effet par édition, conserver le texte corrigé d’origine
comme brouillon et recalculer la plage. SplitFragment crée deux enfants, chacun reçoit sa copie
indépendante à revoir. Une transaction couvre aussi runs de style, liens mot à mot, sélection et
surcharges. Sur sélection multiple, ne proposer que les propriétés applicables à toutes les cibles.

**Reprise durable.** Identifier chaque génération par UUID du projet, révision, version de schéma et
empreinte du manifeste. Le worker prend un instantané immuable avant l’écriture et acquitte
précisément cette révision. Si une édition arrive pendant l’écriture, laisser la nouvelle révision
en attente. Conserver deux générations complètes. Examiner la plus récente valide après un arrêt
brutal, reconstruire l’index de l’accueil à partir de celle choisie. Une lecture de contrôle peut
récupérer un fichier complet dont l’index est obsolète. La persistance des données et du répertoire
au passage d’une coupure de courant est à éprouver sur chaque système de fichiers. Utiliser le
stockage privé pour l’écriture atomique, y conserver la sortie finale si une copie vers un
fournisseur de documents échoue. [QSaveFile](https://doc.qt.io/qt-6/qsavefile.html) ·
[Stockage partagé Android](https://developer.android.com/training/data-storage/shared/documents-files)

## Relation entre occurrences audio et vidéo

Le document possède avLinks et les occurrences. Le contrôleur distingue le clip actif (cible des
paramètres de flux) de la sélection temporelle étendue à ses partenaires. EditSession calcule cet
ensemble à partir des IDs persistés, valide tous les bords, pistes et réserves puis publie un seul
delta réversible. L’aperçu et le rendu lisent les positions résultantes. « Délier l’audio et la
vidéo » enlève la relation sans modifier les ressources. À l’import éditable, le résolveur retrouve
les médias au niveau des assets ; il ne reconstruit jamais de lien à partir d’un fichier commun.
Les sous-titres créés manuellement ou par segmentation IA peuvent référencer une occurrence audio
par `audioClipId`. La création choisit le plus grand chevauchement temporel, puis la première
piste audio dans l’ordre de la timeline en cas d’égalité. La segmentation IA ne considère que
les pistes utilisées dans son mix. Les déplacements suivent l’occurrence audio. Les rognages et
les découpes affectent les sous-titres concernés et réaffectent les parties conservées au bon
fragment audio dans la même opération d’historique.

## Acquisition de médias

Les panneaux Projet et Sources partagent la colonne gauche. Leur séparateur a sa propre
position, à mi-hauteur au départ. Sur téléphone, Sources utilise la hauteur disponible
pour parcourir le catalogue, et le retour au montage restaure la timeline.
Les catalogues sous `src/media/sources` gèrent la recherche, la pagination et les variantes
de leur fournisseur. La galerie applique les filtres aux fichiers importables. Le service
de liens recherche les exécutables installés sur ordinateur puis acquiert les outils manquants
à la première utilisation. La galerie affiche dix résultats correspondant aux filtres par lot.
Elle complète la vue au démarrage puis demande un lot à chaque arrivée en bas. Le catalogue
partage son cache de pages entre projets et conserve les résultats excédentaires pour le lot suivant.
Changer de fournisseur efface la recherche et conserve les filtres du projet.

`MediaAcquisition` capture le projet et la position demandée. Il dispose d’un accès ami à
`ProjectStore` pour réutiliser sa session et son importeur sans élargir l’API publique QML.
Lors d’un dépôt depuis la galerie, le chutier affiche la miniature et l’avancement du transfert.
Le planificateur de la timeline utilise la piste et le temps du lâcher, puis les flux mesurés du
fichier. L’import et le placement forment une seule opération annulable. Une modification des
pistes ou des clips pendant le transfert invalide la destination capturée.
Après téléchargement, il confie la copie privée et l’analyse du fichier à `MediaImportJob`. Pour une récitation minutée,
`RecitationLibrary` vérifie les minutages du chapitre avant de les proposer dans le formulaire.
Le formulaire capture le début de la timeline ou la position du curseur au clic, y compris pour
l’audio seul. `SourcePlacement` réutilise le placement audio et la résolution du corpus. L’asset,
l’occurrence audio et les sous-titres liés sont publiés dans une seule opération annulable.

[Contrat de disque et paquet](format-projet.md) ·
[Règles de sélection et d’édition](organisation-editeur.md#gestes-sur-un-média-son-et-image)
