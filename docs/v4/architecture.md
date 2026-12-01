# Architecture du moteur V4

Les [diagrammes de composants, de classes et de séquence](moteurs-et-revue.md) complètent les
limites ci-dessous. Le [format de projet](format-projet.md) fixe les noms sur disque.

## Dépendances et propriétaires

| Module CMake proposé   | Dépend de                      | Responsabilité, sortie                                                                                                                                        |
| ---------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| document               | STL                            | Valeurs de projet, identifiants stables, validation des références et des intervalles. Aucune fenêtre ni lecture disque.                                      |
| edition                | document                       | Session propriétaire du document courant, commandes et révisions. Un seul écrivain, sur le fil UI.                                                            |
| corpus                 | document                       | Résout une référence dans une lecture, fournit mots, glyphes, référence de traduction et provenance. Le téléchargement appartient à l’adaptateur fournisseur. |
| media                  | document                       | Sonde les flux et résout un AssetId en lecteur seekable. Vignettes et enveloppes audio sont régénérables.                                                     |
| composition            | document résolu, media         | Évalue un instant dans un instantané immuable. Produit géométrie, glyphes, ordre, opacités et positions source.                                               |
| sortie                 | composition, media             | Horloge d’export, mixage, rasterisation, encodage, multiplexage.                                                                                              |
| stockage / plateformes | document, contrats applicatifs | JSON versionné, fichiers privés, sélection de sources, publication et partage.                                                                                |
| presentation           | edition, services applicatifs  | Modèles Qt sur fil GUI, notifications de changements et actions. QML ne calcule aucun timing de rendu.                                                        |
| application            | tous                           | Construit les implémentations et les injecte. Les services n’accèdent pas à une session globale.                                                              |

## Contrats à introduire au fil des étapes

- **ProjectDocument** contient schemaVersion=1, UUID, revision, canvas (dimensions, cadence
  rationnelle), assets, pistes ordonnées et clips. Asset contient UUID, chemin relatif privé,
  empreinte du contenu, flux et durée. Clip contient UUID, trackId, position projet [in,out),
  sourceIn et payload typé (audio ou vidéo avec assetId, ou sous-titre). Les deux parcours partagent
  pistes, styles, sauvegarde et historique.
- **Fragment** contient lecture, sourate et aya (numérotation du corpus), indices de mots 0-based
  inclusifs et version de corpus. Les glyphes d’une police paginée ne servent jamais d’identifiant
  de mot. Distinguer fragment, texte libre, formule prédéfinie et silence. Étendre par timings de
  mots, éditions, groupes visuels, provenance et états de revue.
- **EditSession.execute(command, expectedRevision)** renvoie revision et ensemble des IDs modifiés,
  ou erreur typée (référence absente, bornes invalides, conflit). ImportMedia crée ressource et clip
  en une opération. PlaceFragment refuse un fragment vide ou hors durée à l’étape 29. MoveBoundary
  enregistre les deux voisins et traductions affectées. Construire et valider le changement complet
  avant publication. Mémoriser les valeurs avant/après, annuler/rétablir par ID, vider la branche de
  rétablissement après une nouvelle action. Un glisser a un état transitoire et une seule commande
  au relâchement. Undo/redo publient eux aussi une nouvelle révision monotone.
- **Session de lecture** possède position, lecture/pause, sélection, zoom et espace actif. Ce sont
  des états de vue. Une réponse d’aligneur porte revision et IDs sources. Après modification
  concurrente, proposer revue/recalcul avant application en une commande.
- **AssetImporter.import(source, stop)** sonde une copie temporaire, vérifie le flux audio
  décodable, renvoie ressource préparée. Annulation ou rejet supprime le temporaire. Promouvoir la
  ressource avant de référencer son fichier dans un document durable. Garder les blobs encore
  nécessaires à undo et aux exports actifs.
- **Composition.evaluate(snapshot,t)** renvoie un FramePlan ordonné.
  **Rasterizer.draw(plan,target)** emploie la même composition pour le moniteur et le job.
  **Encoder** accepte format, cadence et PTS négociés, consomme image ou surface, retourne paquets
  ou erreur et possède une phase de drain. Cette frontière sépare logiciel de matériel. Les
  implémentations de **FileAccess** offrent sélection, ouverture en lecture et publication avec
  résultat (localisateur durable ou échec). Android peut fournir un descripteur non seekable. Copier
  une fois dans l’espace privé puis utiliser les mêmes lecteurs.
- **ProjetRepository.load(id)/save(snapshot)** valide puis rend une valeur ou une erreur structurée
  incluant le champ en cause. **ExportJob.start(snapshot,range,preset,destination)** possède les
  ressources jusqu’à un seul résultat final. Interroger les capacités avant d’accepter le job. QML
  appelle des méthodes de contrôleur, observe ClipListModel (id, piste, in/out, référence, état),
  AssetListModel et JobModel (phase, fraction facultative, erreur, destination). Les workers passent
  des valeurs immuables par signaux en file. Aucun QObject graphique partagé entre threads.

## Un document pour la récitation et la parole

Le manifeste v1 enregistre `initialWorkflow = recitation | captionVideo` comme préférence
d’ouverture. Un preset facultatif (khutba, cours, poème) initialise des réglages. La validation
autorise toujours les deux types de sous-titres dans un projet. Pour un manifeste sans préférence,
ouvrir sur les outils de récitation historiques et conserver tous les clips.

`SubtitleClip {id, inUs, outUs, styleId, content, translations[]}` partage sélection, rognage,
styles et commandes. Son contenu est une union discriminée : `FreeText {text, language}` accepte la
saisie Unicode ; `QuranFragment {reading, surah, ayah, firstWord, lastWord, corpusVersion}` désigne
la plage canonique. Pour un extrait publié, conserver édition, version, aya de correspondance et
bornes dans les unités de cette édition ; pour une traduction libre, conserver texte, langue et
provenance. Changer la police ou les bornes temporelles ne modifie aucun contenu. Après scission,
rattacher uniquement le clip sélectionné ; conserver son ID, ses temps et son style. L’inverse de la
commande restaure le texte libre original et ses traductions. Une citation ordinaire peut annoter
une plage de texte libre sans acquérir de référence coranique.

En amont du rendu, le constructeur de snapshot transforme les clips en **ResolvedSubtitle** (temps,
runs de texte, direction, police et style). Pour FreeText il utilise directement le texte. Il ouvre
le fournisseur de corpus à la première référence coranique seulement, résout mots et traduction puis
fige les runs et leurs versions pour le job. Invalider les résultats affectés par une modification
d’édition, de lecture ou de plage. Un fragment non résolu indique l’ID concerné et bloque la sortie
de la plage affectée. Composition et export consomment les mêmes valeurs résolues sans dépendance au
corpus. L’ouverture, le seek et l’export d’un projet entièrement libre doivent réussir avec le
fournisseur de corpus désactivé.

À partir de l’étape 41, transcription, correction, traduction et détection renvoient des
**propositions** (révision de départ, identités et empreintes des sources, intervalle, valeur
proposée, provenance, éventuelle incertitude). Le fil UI permet d’écouter, de corriger, de refuser
ou d’accepter par ligne. Revalider références, source et absence de conflit à l’application. Une
seule transaction applique le sous-ensemble accepté ; annulation, résultat périmé ou refus laissent
les clips intacts.

## Temps

Proposition : int64 signé en microsecondes, intervalles [début,fin), aucune durée négative.
Conversion depuis PTS et timebase rationnelle par multiplication/division entière élargie. Pour
l’image n à cadence p/q évaluer floor(n × q × 1 000 000 / p), en partant du début de plage. Émettre
tant que cet instant précède la fin. Index audio de frontière = ceil(t × fréquence / 1 000 000),
plages d’échantillons adjacentes disjointes. Retime source par rapport à sourceIn et vitesse
rationnelle, boucle modulo durée positive après trim. Sélection vidéo VFR par PTS de présentation
englobant cet instant, seek à l’image clé antérieure puis décodage. En aperçu, position issue des
échantillons effectivement joués, compteur monotone sans audio. Seek vide les files et incrémente
une génération pour ignorer les retours périmés. L’export avance par indices absolus, indépendamment
du temps mural. À la jonction exacte le nouveau clip est actif. Les étiquettes de timecode arrondies
sont uniquement affichées.

## Stockage et reprise

Répertoire privé par UUID, document JSON UTF-8, sous-dossier assets, cache évictable externe. Le
[contrat v1](format-projet.md) fixe les clés persistées, les références de flux, leurs valeurs par
défaut et deux manifestes complets. Séparer préférences, clés fournisseur et état du projet. À
l’ouverture, prendre un verrou d’écriture, valider version, liens et unicité des IDs. Ouvrir une
seconde instance en lecture seule. Ressource manquante : emplacement réservé, relier par empreinte,
bloquer les exports affectés.

Sauvegarde manuelle et automatique après commande validée, regroupement court (cible 1 s), immédiate
à la suspension si possible. Un écrivain sérialise les snapshots en ordre de révision. Écrire dans
le même volume, synchroniser puis remplacer atomiquement le manifeste, garder la précédente version
valide. Marquer enregistré seulement après succès pour la révision écrite. Une panne peut perdre les
gestes depuis le dernier checkpoint. Au redémarrage comparer manifeste et sauvegarde validés,
proposer date et révision récupérables, ignorer le temporaire incomplet. Échec disque plein conserve
l’état sale. Ne nettoyer les orphelins qu’après validation d’un manifeste récupérable. Une migration
N→N+1 produit une copie, relue avant bascule. Version future : préserver le fichier et expliquer la
version requise.

## Import V3 ultérieur

Manifeste V4 à l’étape 05. À l’étape 53, importer JSON individuel, backup historique/tableau ou
version 2 avec lots, et paquet avec médias/images/polices (D, src/lib/services/ProjectService.ts,
parseProjectsBackup et ProjectPackageManifest). Lire dans une zone temporaire, limiter tailles,
refuser chemins sortants, créer de nouveaux UUID et une table de correspondance. Convertir unités,
classes CustomText/CustomClip, index de mots, éditions et styles par ID. Pour chaque famille de
clips confronter les tests de frontière à l’aperçu V3 avant de décider l’ajout d’une milliseconde à
une fin inclusive. Traduire la sentinelle image de durée zéro en fond de projet. Préserver les
données inconnues en métadonnées et produire un rapport par élément non représentable. Ouvrir la
copie seulement après contrôle des références. Jamais d’écriture dans la source.

## Plateformes

Binaire desktop et paquet Android utilisent le même document, la même horloge et le même
ordonnanceur. Sur Android isoler URI, audio focus, interruption d’activité, stockage et notification
de traitement. Un futur port iOS remplace les adaptateurs par document picker et URL à accès limité,
partage système et session audio avec interruptions. Prototyper accès après relance, suspension
durant export, VideoToolbox/Metal et distribution des codecs sur appareil signé. Reprise depuis le
projet durable, job interrompu à relancer.
[Document picker Apple](https://developer.apple.com/documentation/uikit/providing-access-to-directories)

## Cas de frontière qui engagent les implémentations

**Horloge.** Conserver la timebase rationnelle et les PTS originaux du média, ainsi que l’écart
d’origine de ses flux audio et vidéo. Pour une saisie ou un PTS converti en microsecondes, arrondir
au plus proche et résoudre l’égalité vers l’instant ultérieur. Une durée provient de la différence
de deux positions absolues arrondies. Au montage l’aimantation reste une opération explicite de la
session. À l’export CFR le plancher spécifié plus haut s’applique à l’évaluation de chaque image.
Utiliser un intermédiaire élargi ou une routine de changement de base qui signale les dépassements.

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
Un seek incrémente sa génération avant de purger son et image. L’aligneur local et le fournisseur
distant implémentent la même opération IAligner.submit(audioId, empreinte, plage, lecture, options,
revision, stop) → proposition ou erreur. Elle retourne timings, couverture, confiance, provenance et
unités. La session valide à nouveau révision et corpus lors de l’application. Une demande
strictement locale peut rendre « mots non alignés » ; l’enrichissement externe est un choix
distinct. Cette interface existe parce que deux fournisseurs peuvent réellement se substituer. Le
document, les calculs de temps et les règles de coupe restent des types concrets.

**Édition ou simple recalage.** MoveBoundary temporel préserve la traduction validée et les plages
de mots. RepartitionWords exige deux segments adjacents de la même aya et des timings cohérents.
Afficher l’effet par édition, conserver le texte corrigé d’origine comme brouillon et recalculer la
plage. SplitFragment crée deux enfants, chacun reçoit sa copie indépendante à revoir. Une
transaction couvre aussi runs de style, liens mot à mot, sélection et surcharges. Sur sélection
multiple, ne proposer que les propriétés applicables à toutes les cibles.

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

**Import historique.** Un JSON sans assets peut rester consultable avec médias hors ligne. Pour
relier un fichier, comparer au moins nom, flux, durée et empreinte si disponible. Une réinstallation
Android peut révoquer un accès URI conservé. Ne transformer un chemin externe en ressource gérée
qu’après sélection/autorisation. Rendre un rapport avec source, type reconnu, ressource manquante,
champ ignoré, effet sur le rendu et choix de remplacement. Cas de recette : ouvrir trois variantes
(JSON, backup/lot, .qc), interrompre avant validation, réimporter deux fois, vérifier le hachage des
entrées avant/après et retrouver les IDs remappés dans chaque relation.

## Relation entre occurrences audio et vidéo

Le document possède avLinks et les occurrences. Le contrôleur distingue le clip actif (cible des
paramètres de flux) de la sélection temporelle étendue à ses partenaires. EditSession calcule cet
ensemble à partir des IDs persistés, valide tous les bords, pistes et réserves puis publie un seul
delta réversible. L’aperçu et le rendu lisent les positions résultantes. « Délier l’audio et la
vidéo » enlève la relation sans modifier les ressources. À l’import éditable, le résolveur retrouve
les médias au niveau des assets ; il ne reconstruit jamais de lien à partir d’un fichier commun.
[Contrat de disque et paquet](format-projet.md) ·
[Règles de sélection et d’édition](organisation-editeur.md#gestes-sur-un-média-son-et-image)
