# Export vidéo natif V4

Voir [Moteur vidéo V4](rendering.md) pour le socle commun, les unités de temps et le parcours de
prévisualisation. Le code historique des captures DOM, PNG et plans TGA est décrit dans
`git show 57963379:documentations/video-export.md`. Il n'intervient plus dans la création du MP4.

## De l'interface au fichier

1. `src/lib/services/export/Exporter.ts` capture la révision demandée avant les attentes
   asynchrones. Le nom et le chemin validés restent liés à cette demande. Les plages d'un même
   export partent de la même copie. Le lot appelle `queueProjectVideo` avec le projet et le chemin
   réservés pour chaque entrée. `ExportQueue.enqueue` réserve les ressources auprès de Rust.
   `ExportService` écrit la copie V4 dans le dossier des exports et conserve les préférences
   d'encodage avec le travail. `runExport.ts` recharge cette copie sans installer de projet actif.
   Il précharge les variantes arabes des valeurs de base, des surcharges et des images clés, puis
   construit `media`, `captions` et `output`. Les fichiers média restent référencés par chemin.
   Modifier ou retirer un fichier source sur disque pendant le traitement peut donc affecter le
   résultat. Vérifier cette entrée aussi pour les lots. Les tests de `nativeCaptions` et de
   `nativeMedia` vérifient les données transmises au moteur.
2. `output.ranges` contient les plages retenues après sélection, découpe des récitations et
   exclusions. Le rendu avance à la cadence de sortie et retrouve, pour chaque image, le temps dans
   le projet. Un saut de plage réinitialise les décodeurs. La durée ajoutée par une carte
   promotionnelle éventuelle est prise en compte séparément.
3. `src-tauri/src/render/export.rs` reçoit `render_project`, enregistre le travail par `exportId` et
   lance la composition hors écran. Sur desktop, deux tampons alternent entre `Gpu::draw` et FFmpeg.
   On attend uniquement la soumission de la trame à écrire, puis on vide la file dans l'ordre en fin
   de vidéo. Les lignes RGBA sont alignées sur 256 octets. FFmpeg reçoit la largeur `stride / 4` et
   un `crop` à l'origine avant les autres filtres si nécessaire (1088 → 1080 pixels en portrait).
   Seules les sorties PNG du mode « images » exigent une copie des lignes compactes côté CPU. Une
   image seule utilise un seul tampon.
4. `mix` dans `render/export/audio.rs` intersecte les clips et les plages, applique leurs offsets et
   volumes, puis prépare un PCM stéréo flottant à 48 kHz. Des blocs bornés ouvrent uniquement les
   décodeurs des sources qui se chevauchent. Le rendu signale la limite à 16 sources simultanées sur
   Android et 64 sur desktop. Le PCM temporaire préserve les plages silencieuses et occupe environ
   23 Mo par minute de sortie. FFmpeg applique les fondus de sortie et encode le MP4 avec AAC.
   L'export est terminé après fermeture du flux, validation de l'encodeur et publication du fichier.
5. `render_progress` retourne des millièmes, convertis en pourcentage par le coordinateur.
   `cancel_export` renvoie `false` si la réservation a été retirée avant démarrage, `true` si le
   moteur a accepté l’arrêt et `null` lorsqu’il est trop tard. Dès le début de la publication, le
   moniteur attend le chemin définitif ou l’erreur, même en cas de demande d’annulation. Les
   fichiers temporaires privés de vidéo et de PCM sont supprimés en sortie de portée.

## Adaptations natives

**Desktop.** `platform.rs` résout FFmpeg/FFprobe et utilise les pipes du processus.
`src-tauri/src/render/encoding/codec.rs` conserve le choix des encodeurs selon le profil et la
résolution. Sur macOS, une sonde VideoToolbox à la taille et à la cadence demandées impose
`-allow_sw 0`. Si elle échoue, l'export sélectionne un encodeur logiciel. Pour le diagnostic, lire
le dernier `encoder:` plutôt que la première sélection candidate. Les modes alpha MOV/ProRes et
WebM/VP9 suivent un chemin distinct. La publication sans écrasement passe par un lien physique.

**Windows.** En mode Auto, si FFmpeg signale un échec de l’encodeur NVENC, Quick Sync ou AMF après
la sonde, la vidéo repart une fois du début avec le profil logiciel habituel du même codec (libx264
ou libx265). Le moteur graphique et les préférences du projet restent inchangés. Le choix explicite
du GPU reste strict. Une rupture de canal sans diagnostic de l’encodeur ne suffit pas à relancer
l’export.

**Android.** Le service privé `:export` héberge les sondes, le rendu et l’encodage. L’éditeur
conserve les réservations, la pause, l’annulation et la publication SAF. Si le service disparaît ou
si FFmpeg intercepte un signal d’arrêt sans annulation, une reprise avant publication repart du
début en RGBA avec un encodeur logiciel et, en mode automatique sur les pilotes compatibles, OpenGL
ES en priorité. Si l’ouverture de ce moteur échoue, les adaptateurs Vulkan autorisés restent
disponibles, en commençant par le logiciel. Le profil de secours est mémorisé par codec après une
reprise réussie suivant un crash natif confirmé. Le canal de contrôle reste disponible pendant le
rendu. L’éditeur détache les moteurs inactifs après 15 à 20 secondes.

La sonde des formats se retire si un export occupe déjà le moteur, y compris pendant une pause.
L’encodeur est revérifié au démarrage du travail en file. `render/android.rs` teste MediaCodec puis
les alternatives FFmpegKit. La sonde vérifie la présence de Kvazaar sans ouvrir cet encodeur H.265.
Une deuxième ouverture dans le même processus peut déclencher un arrêt natif. Le moteur est donc
renouvelé après un export H.265. Le recadrage HEVC conserve les dimensions demandées quand
l’encodeur impose des multiples de huit. Une règle du catalogue peut exclure l’encodage matériel
globalement ou seulement en H.265. Après encodage, l’éditeur reste propriétaire du fichier
temporaire privé et effectue la copie vers le fournisseur. En cas d’échec de la copie, il conserve
le fichier sous un nom `QC-Recovery-…` quand le renommage est possible. Le contrôle d’un dossier SAF
attend au plus 30 s. La copie expire après 60 s sans progression et le plugin tente de supprimer
uniquement le document incomplet qu’il a créé. Le moniteur conserve le nom demandé si la lecture du
nom final dépasse 5 s.

Les FIFO remplacent stdin/stdout. La lecture audio est annulable et tolère 60 s sans octet. Si
FFmpeg échoue avant l’ouverture de l’encodeur, sa cause détermine si une reprise est possible. Le
GPU dessine la trame suivante pendant que la précédente part vers la FIFO. La copie GPU attend que
`write_frame` ait libéré **l'unique tampon de lecture**. Le stockage de calcul YUV est distinct. La
dernière image est écrite avant fermeture de l'encodeur, y compris si la vidéo ne contient qu'une
image.

Après la composition des textes, `shaders/yuv.wgsl` produit du YUV420P BT.709 à plage limitée si la
vidéo est opaque, la largeur multiple de 8, la hauteur paire et au moins égale à 8 et si le stockage
tient dans la limite du GPU. FFmpegKit reçoit alors la largeur réelle. Sinon le chemin RGBA conserve
l'alignement et le recadrage desktop. Le shader `blur_single` utilise les 25 décalages précalculés
de la texture déjà composée pour un masque vertical simple. La passe générale traite les autres
configurations.

Le plugin Kotlin garde les sessions actives jusqu'au résultat terminal ou à l'annulation. L’éditeur
publie le fichier du cache privé via `publishFile`. La forme d'onde audio utilise également
FFmpegKit. La progression Android évite la transition de largeur de 300 ms.

### Coordination des exports

Toute vidéo passe par `ExportQueue.processExportQueue` après inscription. Ce point d'entrée commun
réserve le travail avant toute attente et vérifie de nouveau son état après l'écriture du moniteur.
Sous Windows, Linux, macOS et Android, `runExport.ts` charge chaque copie figée dans la fenêtre qui
a reçu la demande. Il appelle directement `render_project` et met à jour le moniteur local sans
créer de WebView ni d'iframe. Sur ordinateur, les rendus parallèles ont chacun leur copie et leur
suivi. Sur Android, vidéos et images partagent un seul créneau. La file attend la fin des appels de
notification et l'arrêt du service au premier plan avant de passer au fichier suivant.

La progression du moteur est interrogée toutes les 300 ms, sans requêtes concurrentes. Le moniteur
reçoit la progression immédiatement et sans transition de largeur sur Android. Les écritures
intermédiaires de la liste sont regroupées sur 750 ms. Les états terminaux sont enregistrés
immédiatement avec l'URI publiée pour l'ouverture et le partage. Le bouton d’annulation de la
notification interroge directement le moteur, même si la WebView est suspendue. La publication
finale reste protégée et le marqueur est réinitialisé avant le projet suivant. L'export d'images
vers un dossier et la publication YouTube restent disponibles sur desktop.

### Moniteur et historique

La barre de titre suit les changements d'état de la file. Le panneau compact, la modale et le tiroir
Android partagent la sélection, la recherche et la rédaction QuranReflect. Les cartes chronomètrent
uniquement les rendus visibles en cours, hors pauses. La vitesse finale divise la durée produite,
plages et promotion comprises, par le temps enregistré. Les lignes de l'historique sont montées par
blocs de vingt et partagent les aperçus du projet pendant l'ouverture du panneau.

Chaque lot vidéo confirmé publie son plan dans `services/export/batchRuns.ts`. Un appel à
`BatchVariants.run` conserve le même identifiant pour toutes ses variantes. Le couple `runId` et
`order` relie chaque sortie au travail effectivement soumis. Les sorties bloquées et celles déjà à
jour sont comptées séparément. Le plan en mémoire disparaît après la dernière sauvegarde du lot. Les
fichiers soumis conservent leurs métadonnées dans l'index. Seule `ExportQueue` pilote le moteur. Sur
ordinateur, les lots et variantes soumettent les vidéos dans l’ordre et suivent jusqu’à deux rendus
à la fois si le parallélisme est activé. Dès qu’une place se libère, la sortie suivante peut
démarrer. Sur Android ou en mode séquentiel, la limite reste à une vidéo. Le nettoyage vérifie de
nouveau la sélection après confirmation, exclut les lots actifs et les publications en cours et
conserve les fichiers et les manifestes.

Tester avec `npm run test:browser -- --run ExportMonitor.svelte Prompts.svelte TitleBar.svelte`.

### Protection des médias et reprise de l'index

- `services/export/ExportQueue.ts` énumère les sources de la composition figée via `mediaPaths`.
  Inclure les nouveaux types de médias et les valeurs des images clés. Les chemins réservés par
  `exports/reservations.rs` couvrent les entrées et la destination, y compris pendant l'attente.
  Plusieurs travaux peuvent lire la même entrée. Un conflit de destination bloque l'inscription.
- Modifier le projet ou retirer un clip de la timeline reste possible. Pour supprimer physiquement
  un média, passer par `platform/mediaRemoval.ts`. Une suppression groupée réserve tous les chemins
  avant de commencer. Une annulation avant rendu peut libérer la réservation immédiatement. Une fois
  le moteur lancé, lui seul libère ses ressources à la fin de la lecture. Cette protection est
  locale au processus et ne bloque pas une modification externe.
- `exports/persistence.rs` sérialise la lecture et la fusion sous verrou. Chaque fenêtre ne remplace
  que les identifiants dont elle a la charge. L'écriture atomique de `v4/exports.json` valide la
  publication. L'échec ultérieur de `exports.backup.json` déclenche un avertissement.
- Si l'index est absent ou invalide, seule une sauvegarde validée peut le restaurer. Les octets
  invalides sont préservés dans `exports-corrupt-*.json` avant remplacement. Une restauration est
  signalée. Si les deux fichiers sont absents, la liste initiale est vide. En cas d'échec de
  récupération, conserver les originaux et signaler l'erreur. Au redémarrage, la fenêtre principale
  marque les travaux interrompus comme annulés puis retire leurs copies privées.

## Vérification de la préparation V4

- Le test Node de `Exporter.spec.ts` simule le stockage Tauri et le lancement du coordinateur. Il
  change le projet actif, le nom et le codec pendant l'attente, puis recharge le travail. Il vérifie
  aussi la lecture d'un projet V4 dans une sauvegarde de lot au format externe 2.
- Le test Chromium de `nativeCaptions.spec.ts` compare une page d'aperçu avec la scène reconstruite
  après sérialisation JSON, édition de la source et fermeture du projet. Il couvre l'arabe, la
  traduction française, leurs indices et temps WBW, une surcharge locale et le fondu d'une image
  clé.
- Ces essais s'arrêtent aux entrées de la commande de rendu. Ils ne mesurent ni la vitesse du GPU ni
  les flux encodés sur appareil.

## État vérifié le 12 décembre 2026

Lors des tests V4, l'APK debug `com.qurancaption.unified` (signature v2, ARM64 uniquement) a été
installé et testé sur Xiaomi 12. Voir les
[contrôles de prévisualisation](rendering.md#première-validation-sur-xiaomi-12-android-15). Avec
`fa458af0`, une copie d'Al-Jumu'ah a été exportée depuis le formulaire compact. Le moniteur a reçu
la progression de 0 à 100 % et le service Android a publié la notification de fin. MediaStore a
renvoyé une URI dans Téléchargements. FFprobe a confirmé 150 images H.264 en 1080 × 1920 à 30 i/s et
deux pistes de 5 s (vidéo et AAC). La copie de travail a été retirée. L'annulation au chargement a
aussi été vérifiée. Cet essai fonctionnel court en debug ne mesure pas le débit en release.

### Essais isolés de la branche d'architecture

Le 12 décembre 2026, une copie de travail intermédiaire entre `f14f9e7a` et `718c3fb0` a été
compilée en release pour Windows et Android ARM64. L'entrée de test de la WebView remplace l'accueil
et utilise un identifiant distinct. L'APK de test est signé avec la clé de débogage et permet la
lecture de son propre rapport. La publication Android est remplacée dans cette copie par une
écriture privée. Le paquet éphémère a été retiré après contrôle. Aucun changement de ce dispositif
dans les sources livrées.

Sur les deux appareils, le scénario charge le tutoriel V4 avec une mire animée 540 × 960 à 30 i/s et
un sinus de 440 Hz, passe les dimensions de sortie du paysage au portrait et insère une vidéo dans
la piste. Il annule, rétablit, sauvegarde, renomme, remplace le fichier puis rouvre et duplique le
projet avec ses médias. `native_preview` confirme les positions 0,50 et 1,75 s. Les sept intervalles
de scène alimentent `render_project` avec le profil `balanced` et la plage de 0 à 5 000 ms.

| Appareil  | Durée de l'appel de rendu | Vidéo H.264                     | Audio AAC        |
| --------- | ------------------------: | ------------------------------- | ---------------- |
| Windows   |                   2,895 s | 1080 × 1920, 30 i/s, 150 images | 48 kHz mono, 5 s |
| Xiaomi 12 |                   2,608 s | 1080 × 1920, 30 i/s, 150 images | 48 kHz mono, 5 s |

FFprobe donne le même début à 0 et une durée de 5,000 s pour chaque flux. FFmpeg a décodé les deux
fichiers en entier. Le niveau audio moyen atteint −21,1 dB et la crête −16,1 dB. À 1,50 s, les deux
images montrent la Basmala, la traduction anglaise, le titre et le récitant. Le style anglais
appelle Georgia, dont le remplacement dépend des polices installées. Les retours à la ligne
diffèrent. Le trait gauche du premier rang QPC2 atteint le bord de l'image sur les deux sorties. Le
scénario a conservé la disposition paysage du tutoriel sans appliquer le préréglage de création
portrait.

Ce passage court ne chronomètre ni le formulaire, ni la file, ni la publication. Il ne permet pas de
comparaison de débit avec Al-Jumu'ah. Le parcours des cinq onglets et le coordinateur d'export sont
contrôlés séparément avec des doublures des appels natifs.

### Références de performance avant unification

| Cible                               | Observations                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Windows                             | Ouverture d'une copie V3, modification, sauvegarde et réouverture, prévisualisation et exports ciblés depuis l'application. Sur RTX 3060, projet V3 de 216,738 s avec vidéo en boucle et QPC2, H.264 CRF 16 à 30 i/s. V4 release 1080 × 1920 en 29,51 s contre 58,07 s pour la V3 (1080 × 1918). Sur les extraits de 12 et 16 s, les MP4 V4 sont identiques octet par octet avant et après optimisation.                                                                                                                                                                       |
| Xiaomi, prototype                   | Paquet `com.qurancaption.wgputest`, clips de démonstration, export 720p de 12 s avec audio, chroma key et sous-titres.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Xiaomi, application                 | `ad2df9ff`, APK ARM64 debug isolé `com.qurancaption.v4test` sur 2201123G. Copie V3 ouverte depuis l'accueil, lecture, pause, seek, forme d'onde, style, annulation/rétablissement et réouverture. Bouton Export, progression et publication MediaStore. H.264 MediaCodec, 1280 × 720, 25 i/s, 145 images, AAC stéréo 48 kHz. De 750 à 6 800 ms avec exclusion de 2 750 à 3 000 ms, soit 5,8 s mesurées sur les deux flux. Export en 9,55 s en debug. Deux clips de fond, incrustation sur vert, arabe, français et WBW.                                                        |
| Xiaomi, release ARM64               | Entrée de `render_project` rejouée sur la copie du même projet que sous Windows, H.264 MediaCodec et AAC. Les 840 premières images passent de 231,27 à 26,98 s. L'ancien export a été interrompu. Extrait optimisé de 30 s publié en 29,65 s, 900 images, sans décalage audio mesuré. Les 870 premiers paquets vidéo coïncident avant le fondu de fin. Avec un seul tampon, PSS médiane en régime établi de 245 Mio contre 264 Mio avant optimisation, pics échantillonnés de 377 et 372 Mio.                                                                                  |
| Xiaomi, optimisations de `84a05b3f` | 6 502 images, 64,64 s en rejouant l'entrée de `render_project`, 74,5 s via l'interface mobile avec le moniteur ouvert, soit environ 87 images/s sur Al-Jumu'ah complet. Cette dernière mesure est la référence Android avant unification. Les quatre MP4 de comparaison avaient la même empreinte SHA-256.                                                                                                                                                                                                                                                                     |
| macOS 15.8.3                        | [DMG ARM64 et Intel](https://github.com/zonetecde/QuranCaption/actions/runs/48975595179) au commit `39b22205`. Lancement depuis le DMG, WKWebView, IPC, pixels dans la fenêtre, CoreAudio, Metal, pause et seek. Deux sorties H.264/AAC à 24 i/s avec deux sources, chroma key, Hafs et français. Images et son décodés du témoin identiques à [l'essai précédent](https://github.com/zonetecde/QuranCaption/actions/runs/48964473031). Sur 48 images, VideoToolbox ARM passe de 1,27 à 0,96 s et libx264 Intel de 1,39 à 0,90 s. Ces durées incluent l'initialisation sur VM. |

Le test macOS local conserve le témoin 640 × 360 et vérifie aussi un export de 49 images en 1080 ×
608 pour couvrir les lignes rembourrées, le bord droit et la vidange du dernier tampon.
`tests/macos/smoke.py` et `preview.js` utilisent des médias synthétiques et pilotent les commandes
depuis la WebView. La sonde de fenêtre sert uniquement à contrôler la visibilité. Le matériel
graphique est virtualisé. Restent à vérifier sur Mac physique la signature à la distribution (DMG ad
hoc sans notarisation), l'éditeur avec de vrais projets, Retina, les performances 1080p/4K, HEVC et
l'écoute sur la durée. Le journal de test est `~/Library/Logs/com.qurancaption.v4test/video.log`.

La
[vérification automatique mobile](https://github.com/zonetecde/QuranCaption/actions/runs/48970154017)
a validé 621 tests sur le commit publié. Sur Android, filtrer Logcat par PID du paquet testé, puis
chercher `Tauri/Console`, `native_preview`, `wgpu encoder` et `ffmpeg-kit`. Vérifier la durée vidéo
et audio, les plages et le fichier publié avant de conclure. Les longues sessions, changements
d'activité, exports en arrière-plan, lots et formats autres que le MP4 H.264 restent à qualifier sur
mobile.

## Cartes automatiques de la V4

Les règles temporelles de SupportPromptService utilisent des jours complets de 24 heures.
HomePrompts sélectionne une annonce ciblée, une mise à jour ou le soutien mensuel. La V4 appelle
exclusivement `/v4/homepage-message` sur ordinateur et `/v4/homepage-message/mobile` sur Android,
sans repli vers les annonces V3. Le numéro de version installé ne détermine pas le flux. Une
campagne avec identifiant conserve son identité lors des corrections de texte. Le bouton de la barre
de titre reste indépendant du rappel.

Le compteur de vidéos avance sur la première transition vers Exported dans applyExportProgress. La
restauration de l’index ne déclenche aucun événement. Les plages et lots réservent un groupe pendant
toute leur exécution, y compris entre deux vidéos. L’invitation QuranReflect concerne uniquement un
rendu individuel avec un passage valide. Le brouillon local v4/reflection/<exportId> conserve la
sélection et le texte sans autorisation de publier. Le bouton de rédaction du fichier permet de le
reprendre.

Après une impression de soutien, les deux emplacements attendent sept jours. Le témoignage attend
trois vidéos réussies et une fin de file sans erreur ni réflexion. Son report dure quatorze jours et
sa fermeture trente jours. Seul un avis confirmé masque la demande d’avis.
