# Du curseur au fichier

## Chemins réellement présents en V3

D = fbc2e77f, A = e5326d6a. Sur D,
src/lib/components/projectEditor/videoPreview/VideoPreviewWorkspace.svelte synchronise le média avec
le curseur (getCurrentVideoTimeToPlay, syncOverlappingAudioPlaybackAtCursor, repli Howler).
VideoOverlay.svelte superpose texte arabe, traductions, noms, images, fonds et décorations.
getCrossfadePreviewNotice signale une différence de lecture des transitions. La documentation
documentations/rendering.md fournit le catalogue des couches.

D, src/routes/exporter/ExporterWorkspace.svelte, startExport → calculateTimingsForRange →
takeScreenshot : isoler le projet dans la fenêtre export, calculer les changements (fragments, mots,
keyframes, états vides), capturer les PNG horodatés. Win/Linux capturent le DOM avec sous-ensemble
de polices système ; macOS a son chemin canvas (ExportScreenshot.ts, MacOSExport.ts, même dossier).
handleSegmentedExport gère les plages discontinues et concatène. Les captures n’ont pas la cadence
du MP4.

D, src-tauri/src/exporter/commands.rs export_video → fast_export.rs run_fast_export →
overlay_plan.rs build_overlay_concat_plan : ordonner les PNG, produire un concat TGA avec alpha,
générer les images intermédiaires de fondu. preprocess.rs preprocess_background_videos adapte les
sources et réutilise un cache temporaire selon le plan. FFmpeg compose fond et texte, ajoute
décalages et mixage audio, encode et multiplexe. Copie audio directe possible dans les cas simples.
codec.rs sonde NVENC, QSV, AMF ou VideoToolbox et permet le repli logiciel. Les chemins direct
opaque et transparent ont des contraintes distinctes. Les détails de cache dans
documentations/video-export.md peuvent dater ; vérifier preprocess.rs avant comparaison.

A, src/routes/exporter/ExporterWorkspace.svelte (executeImageCapturePlan,
startAndroidExportForegroundService, markAndroidExportBackgroundReady) et AndroidExport.ts
(prepareAndroidOverlay, rasterizeAndroidOverlay) : capture WebView/SVG via canvas puis PNG, phase
sensible à l’activité de l’écran, notification avec annulation. src-tauri/src/exporter/commands.rs
(publish_completed_android_export, cancel_export) communique avec
src-tauri/plugins/android-media/android/src/main/java/com/qurancaption/androidmedia/AndroidMediaPlugin.kt
(startFfmpeg, pollFfmpeg, cancelFfmpeg, publishFile, shareUri). FFmpegKit travaille de façon
asynchrone ; codec.rs prévoit libopenh264 / libkvazaar logiciels. L’encodeur matériel Android est
une piste V4. Une recherche chromakey/colorkey/green screen dans src, src-tauri/src et static/styles
aux deux commits ne révèle aucun contrôle de détourage par couleur.

## Plan V4

Le jalon 02 commence par une preuve de faisabilité sur desktop et Android physique. Une fixture
courte combine une image en mouvement, une impulsion audio avec repère visuel et du texte libre
incluant du RTL. Vérifier le décodage, le seek, la composition à quelques PTS connus, le MP4 AVC/AAC
et l’ouverture du fichier publié. Relever mémoire, codec, temps et configuration du paquet. Le
profil minimal de cette preuve sert au premier montage parlé après intégration à l’éditeur.
[Feuille de route](implementation-roadmap.md) ·
[Recettes V1b, V2 et V3](validation.md#recettes-par-jalon)

Les deux parcours entrent par le même snapshot de composition. Dès le montage parlé, les bornes des
sous-titres, le positionnement, les styles, le mixage, le raster et l’encodeur sont communs. Au
jalon 03, le résolveur prépare les fragments coraniques et les extraits d’éditions en amont. Ajouter
transformations de fond et boucles avec les outils de montage du jalon 04.

À l’ouverture de l’export, figer document, polices résolues, paramètres couleur, versions des corpus
utilisés et références de médias. Audio et vidéo ont la même origine. Construire un index de bornes
pour rechercher les clips et mots actifs ; toute animation continue s’évalue à l’instant absolu.
Décoder le fond au PTS source, appliquer rotation déclarée, ratio de pixel, boucle et cadrage (fit =
bandes, fill = rognage autour d’une ancre normalisée). Lisser les transitions entre sources en
lisant les deux pendant leur chevauchement. Faire varier l’alpha dans le temps de projet, borner la
durée à la portion disponible. Une boucle courte revient au même sourceIn, sans allonger l’audio.

Pour la référence logicielle, dessiner les fonds et les glyphes dans une image de dimensions projet
avec QTextLayout/QPainter. Charger la police explicitement, figer métriques et retours à la ligne
dans les coordonnées du canevas. QML affiche l’image ajustée au moniteur et le convertisseur vidéo
reçoit la même composition. Étendre ensuite le plan selon les capacités disponibles. Les effets de
fond, calques, bandeaux, décorations, arabe, traductions et éléments libres suivent l’ordre Z du
document. Fusion visuelle, surlignage du mot actif et anticollision se calculent dans le moteur.
Évaluer la continuité d’affichage séparément par cible d’arabe et par édition traduite. Un groupe
peut rester affiché à une frontière où un autre change. Déterminer le mot actif à partir du clip
réel au PTS. Un vide de piste interrompt tout groupe concerné. Guides et poignées appartiennent à
QML. Pour le premier profil, proposer SDR sRGB prémultiplié en composition avec conversion finale
explicite vers BT.709 et plage et tags cohérents en YUV420p. L’alpha requiert un profil compatible.
Tester le tone mapping avant de qualifier le HDR.

Décoder, recadrer et redimensionner en mémoire. Garder les paquets compressés ou surfaces source le
moins longtemps possible. Cache disque justifié pour source distante/non seekable, proxy réutilisé
après mesures de seeks coûteux, index d’onde ou reprise d’un travail onéreux. Clé = empreinte +
stream + intervalle + transformation + version de moteur. Écriture temporaire puis promotion, quota
LRU, éviction des éléments inutilisés, invalider sur changement de source. Le chemin nominal écrit
uniquement le fichier de sortie temporaire. Chroma key (extension) : détourage sur la source avant
composition, couleur cible, tolérance et douceur ; vérifier bord semi-transparent sur deux fonds et
conserver l’original.

## Plages et sorties

La timeline fournit le montage et les plages à rendre. Les points Entrée/Sortie délimitent un
extrait visible avant mise en file. Des références ou suggestions par sens peuvent préparer ces
bornes. Le job capture ses bornes et le document au moment de l’ajout. Les variantes de fond,
intros, fins et coupes de silence sont représentées sur la timeline avant rendu. Une suppression de
temps agit sur les pistes ciblées avec aperçu des conséquences.

**Exporter l’image au curseur** produit une image du moniteur. **PNG par sous-titre** reste dans les
exports avancés et exporte les clips dans la plage demandée. Les chapitres texte proviennent des
repères de séquence, éventuellement créés depuis les références. SRT/VTT propose Unicode lisible par
défaut et un mode **Glyphes QPC** explicite quand les glyphes et la police du contenu exporté sont
disponibles. Indiquer dans le dialogue la police ou la version requise pour relire ces glyphes.

## Pression mémoire et exécution

Démultiplexer → décoder → composer → convertir → encoder → écrire. Un job possède un budget global
de surfaces ; chaque étape réserve les octets (stride × hauteur de chaque plan, surfaces en vol
incluses) avant allocation et les rend à la dernière référence. Exemple : une RGBA 4K coûte 31,6
Mio, une RGBA 1080p 7,9 Mio. Budget initial à tester de 128 Mio de buffers applicatifs sur Android,
256 sur desktop. Réserver une sortie et le minimum audio avant d’admettre les entrées, sinon refuser
le profil ou choisir un proxy. Compter aussi séparément caches de glyphes, décodeur, GPU et RSS/PSS
réel. Limiter la somme des caches et files, pas seulement le nombre d’images. Si l’encodeur
ralentit, attendre un crédit avant le prochain décodage. Une prévisualisation peut abandonner une
image tardive ; l’export doit les produire toutes. Intercaler audio/vidéo par PTS pour éviter
l’affamement et les paquets accumulés au mux.

Avec libavformat/libavcodec, vider receive jusqu’à EAGAIN avant de réalimenter send ; à EOF drainer
codec et resampler puis écrire le trailer. À l’annulation réveiller toutes les files, interrompre
les E/S, arrêter l’apport, joindre les workers, fermer les handles, retirer le partiel privé.
Publier seulement après fermeture et relecture valides. Sur une destination locale compatible, le
fichier complet peut être promu atomiquement. Avec un fournisseur de documents, attendre le succès
de la copie et de la fermeture avant d’annoncer la sortie. En cas d’échec, demander la suppression
de l’entrée incomplète si le fournisseur le permet, signaler son état et conserver le fichier privé
complet pour réessayer la publication. Utiliser un identifiant unique par job et distinguer
annulation, erreur et interruption du processus.
[Contrat FFmpeg](https://ffmpeg.org/doxygen/trunk/group__lavc__encdec.html)

## Arbitrages à mesurer

Si le temps part en conversion ou composition, prototyper textures partagées et cible hors écran. Si
le codec domine sur Android, tester MediaCodec AVC avec surface, PTS explicites et drain EOS ;
mesurer aussi le coût de transfert GPU/CPU. Conserver le raster comme oracle et le logiciel comme
repli selon capacités. Tester pilotes, rotation, niveaux couleur, saturation thermique, audio
interrompu et activité recréée. Un succès sur émulateur ne qualifie pas un appareil. Avant
diffusion, figer versions, configurations Qt/FFmpeg, bibliothèques liées, polices et droits de
redistribution par paquet. [Qt hors écran](https://doc.qt.io/qt-6/qquickrendercontrol.html) ·
[MediaCodec](https://developer.android.com/reference/android/media/MediaCodec) ·
[Configuration et licence FFmpeg](https://ffmpeg.org/legal.html)

## Sources des prototypes d’export

Le banc d’essai autonome exporte un MP4 H.264/AAC à partir d’un montage synthétique vertical
avec deux sources vidéo, deux pistes audio et des sous-titres prérendus.

- **Windows** — Le script Python construit le graphe FFmpeg, compose les calques, mixe l’audio et
  encode le MP4. L’essai utilise Quick Sync (`h264_qsv`). L’option `--compare-fades` mesure le coût
  des fondus d’entrée et de sortie de 250 ms sur les sous-titres. [benchmark.py](examples/export-benchmark/windows/benchmark.py)
- **Android** — Le prototype compose les calques avec OpenGL ES sur la surface d’entrée de
  `MediaCodec`. Il mélange les sources audio, encode l’AAC et assemble le MP4 avec `MediaMuxer`.
  [BenchmarkExport.java](examples/export-benchmark/android/src/org/qurancaption/exportbench/BenchmarkExport.java) ·
  [VideoRenderer.java](examples/export-benchmark/android/src/org/qurancaption/exportbench/VideoRenderer.java) ·
  [AudioMix.java](examples/export-benchmark/android/src/org/qurancaption/exportbench/AudioMix.java)

Pour rejouer les essais, copier le dossier `examples/export-benchmark` dans un espace temporaire.
Générer les médias avec Python, Pillow et FFmpeg compilé avec libx264 et libass. Le script Windows
accepte `--durations 60 600`. Le script Android utilise le SDK et les outils de compilation 36,
ainsi que le JDK indiqué par `JAVA_HOME`. [Générateur de médias](examples/export-benchmark/assets/make_fixture.py) ·
[Construction de l’APK de test](examples/export-benchmark/android/build-apk.ps1)

## Comparaison des chemins d’implémentation

Le choix porte sur qui possède la timeline, les glyphes et l’horloge. Les appréciations qui suivent
sont des hypothèses d’ingénierie à confronter à la même séquence de référence.

| Option                                         | Ce qu’elle prend en charge                                                                                             | Coût et essai qui départage                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Qt Multimedia seul                             | Lecture d’une source, sorties audio/vidéo, capture et enregistrement. Utile pour le périphérique et pour une vignette. | La logique multipiste, la synchronisation des mots, le mixage et les plages discontinues restent à fournir. Rejouer deux pistes superposées et comparer le seek exact avec la sortie offline. [Qt Multimedia](https://doc.qt.io/qt-6/qtmultimedia-index.html)                                                                                                                                                                               |
| MLT ou GStreamer Editing Services              | Graphe de montage avec sources, transitions, filtres et sortie. Pourrait réduire le développement des raccords.        | Un second modèle temporel, un filtre de texte coranique et le déploiement des plugins sur téléphone restent à qualifier. Essayer si le maintien du moteur de montage dépasse le coût de cet adaptateur. [Modèle MLT](https://www.mltframework.org/docs/framework/) · [GStreamer Editing Services](https://gstreamer.freedesktop.org/documentation/gst-editing-services/index.html)                                                          |
| Évaluateur C++ + Qt Gui + bibliothèques FFmpeg | Contrôle du plan de chaque image et de chaque bloc audio, même composition en temps réel et hors ligne.                | **Référence proposée pour la preuve du jalon 02.** Le moteur gère le buffering, le seek, le drain et la publication. Vérifier une construction compatible avec les distributions visées avant d’étendre le chemin, puis comparer les glyphes par image et le mix par échantillon avant optimisation. [QTextLayout](https://doc.qt.io/qt-6/qtextlayout.html) · [API codec FFmpeg](https://ffmpeg.org/doxygen/trunk/group__lavc__encdec.html) |
| Rendu GPU hors écran + encodeur matériel       | Réutilise le plan C++, rend vers une texture, ouvre la possibilité d’éviter une recopie vers le CPU.                   | À sélectionner seulement si l’aller-retour mémoire ou le raster mesuré justifie la complexité. Tester pertes de contexte, lecture/écriture des surfaces, alpha et PTS sur chaque API. [QQuickRenderControl](https://doc.qt.io/qt-6/qquickrendercontrol.html)                                                                                                                                                                                |

**Mesure isolée sur la machine d’audit, le 1er décembre 2026.** Windows, Intel Core i7-3770, FFmpeg
8.0 full_build Gyan, libx264 à quatre threads. Trois encodages de 300 images synthétiques 1280×720 à
30 i/s avec les dix premières secondes de la fixture audio AAC. Temps muraux rapportés par FFmpeg
1,704 / 1,694 / 1,665 s, médiane 1,694 s. Pic de RSS déclaré 243 228 à 243 412 Kio. Le muxeur null
élimine le fichier et son I/O. Cet essai mesure la génération de mire, le traitement audio et
l’encodage logiciel de cette charge précise. Il ne chiffre ni Qt, ni le façonnage arabe, ni le gain
sur V3, ni la performance Android.

```text
ffmpeg -nostdin -hide_banner -benchmark -nostats -f lavfi -i testsrc2=size=1280x720:rate=30 -i tests/fixtures/audio-retime/sample-recitation.m4a -map 0:v -map 1:a -t 10 -c:v libx264 -threads:v 4 -preset veryfast -crf 20 -c:a aac -ar 48000 -f null -
```

**Première preuve V1b sous Windows, le 2 décembre 2026.** Qt 6.10.3, backend FFmpeg 7.1.3,
MP4 parlé de 8 s, AVC 1280 × 720 à 30 i/s et AAC mono à 48 kHz. Les recherches à 1,75 s et
5,75 s donnent une première image à 1,733 s et 5,733 s. Le décodage retrouve les flashs à 2 s
et 6 s avec le signal audio dans le bloc AAC correspondant, à 21,3 ms près. Un prototype
autonome a produit 240 images avec texte latin et arabe dessiné par QPainter sur [1 s, 6 s),
via Qt Multimedia, h264_mf et AAC. La relecture a retrouvé les repères A/V.

L’éditeur utilise Qt Multimedia pour l’aperçu de la timeline. Sur Windows, l’export MP4
emploie le graphe FFmpeg hors ligne lorsqu’un FFmpeg compatible est disponible. Il compose
les sous-titres prérendus par Qt, essaie Quick Sync puis libx264 et conserve la vérification
et la publication communes. Le moteur Qt sert de repli sur Windows et reste le moteur
d’export Android. La recette Android sur appareil physique reste à effectuer.

**Corpus vérifiable sans projet privé.** D, tests/fixtures/audio-retime/sample-recitation.m4a et
sample-alignment.json. ffprobe lit AAC stéréo 44 100 Hz, 3 610,341995 s ; le JSON annonce 3 608,19
s, 461 segments et 3 868 entrées de mots. Les deux premières plages d’ayat se recouvrent en mots
référencés. Cette fixture vérifie le traitement d’une répétition, du silence final et des temps de
mots relatifs au segment. Conserver les deux durées, mesurer leur différence, et utiliser les PTS
audio pour la durée média.

**Décision de distribution.** Choisir et figer une construction FFmpeg redistribuable par OS
séparément du binaire de mesure. Inventorier modules, options GPL/nonfree, encodeurs disponibles,
licences de chaque police/corpus et mode de liaison Qt avant publication du paquet. Le dépôt V3
contient LICENCE (CC BY-NC 4.0) et BRANDING.md. L’autorisation de distribuer les actifs et le nom
doit être établie dans le contexte du produit. Le build FFmpeg de la machine d’audit ne fixe aucun
choix de licence V4. [Licences Qt par module](https://doc.qt.io/qt-6/licensing.html) ·
[Configuration et licence FFmpeg](https://ffmpeg.org/legal.html)
