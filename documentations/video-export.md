# Export vidéo natif V4

La branche locale `mobile-qc/v4` suit `origin/mobile-qc-v4`. Pour l’unification, partir du
[guide desktop sur qc/v4](https://github.com/zonetecde/QuranCaption/blob/qc/v4/documentations/video-export.md)
et de ce document pour les évolutions Android. Depuis le dépôt desktop, lire la version mobile avec
`git show origin/mobile-qc-v4:documentations/video-export.md`.

## Ce qu’il faut préserver sur Android

- `src/routes/exporter/ExporterWorkspace.svelte` transmet un `$state.snapshot` de la composition à
  `render_project` via l’iframe. Les proxies Svelte ne passent pas par `postMessage`. Conserver les
  plages, la cadence et l’horloge du projet pour les sous-titres, le mixage, les fondus et les lots.
- Dans `src-tauri/src/native_preview/export.rs`, Vulkan dessine et convertit l’image suivante pendant
  que `write_frame` envoie la précédente par FIFO à FFmpegKit. Un seul tampon de lecture CPU suffit.
  Attendre la soumission de la copie concernée, libérer le tampon avant sa réutilisation et vider la
  dernière image. Le tampon de calcul YUV reste distinct du tampon lu par le CPU.
- Conserver la sonde MediaCodec et ses solutions de repli dans `platform.rs`, les sessions FFmpegKit
  actives jusqu’à leur résultat terminal, le service Android au premier plan et l’annulation par
  `exportId`. Signaler la réussite après fermeture de la FIFO, validation de l’encodeur et publication
  du MP4 par le plugin Android. Conserver l’URI retournée par MediaStore.

## Optimisations mesurées

**Flou.** Sur le projet testé, la composition seule plafonnait à 29,7 i/s même sans encodage.
Pour un export opaque sans premier plan, `Gpu::draw` dans `gpu.rs` vérifie à chaque image le ratio
du fond, le cadrage sans zoom ni rotation, l’absence de mélange et de calque sous le filtre, ainsi
que le flou actif avec dégradé `fade-up`. Il précalcule les 25 décalages et leurs poids une fois par image.
`blur_single` dans `scene.wgsl` réutilise alors les emplacements libres de `scene.under` et garde les
25 échantillons, le masque et la teinte. Le rendu seul atteint 64,8 i/s sur le même extrait.
La prévisualisation et toute image qui sort de ces conditions gardent la passe générale.

**Couleur et transferts.** Après la composition des textes, `yuv.wgsl` produit directement les plans
Y, U et V en YUV420P BT.709 à plage limitée. Préserver les arrondis entiers, le filtre bicubique
vertical sur huit lignes et le traitement des bords. La FIFO passe de 8 355 840 à 3 110 400 octets
par image en 1080 × 1920. FFmpegKit reçoit les dimensions réelles et `yuv420p` sans seconde conversion.
Cette voie exige une vidéo opaque, une largeur multiple de 8, une hauteur paire d’au moins 8 pixels
et un tampon compatible avec `max_storage_buffer_binding_size`. Sinon, conserver le RGBA aligné,
le rognage éventuel et les traitements propres aux images et à l’alpha.

**Interface.** `src/lib/components/ExportMonitor.svelte` applique directement la progression reçue
toutes les 300 ms. La transition CSS de largeur sur 220 ms sollicitait la WebView entre les mesures.
Android a compté 9 440 images d’interface avec la transition et 437 sans elle sur les deux sessions,
lancement et navigation compris. Le pourcentage, le temps restant et l’annulation restent disponibles.

## Mesures de référence sur Xiaomi 12

Release ARM64 isolée `com.qurancaption.v4test`, Al-Jumu’ah 1–11, 216,738 s, vidéo de fond en boucle,
flou 1,3, sous-titres, 1080 × 1920 à 30 i/s, qualité maximale, H.264 MediaCodec et AAC 48 kHz.

- En rejouant la même entrée de `render_project`, publication comprise, l’export passe de 207,33 à
  64,64 s. Sur 10 s, le flou précalculé fait passer le temps de 10,51 à 7,45 s, puis le YUV sur GPU
  le ramène à 3,92 s.
- Depuis le bouton Export, moniteur ouvert et moteur optimisé, le temps passe de 121,6 à 74,5 s
  après retrait de la transition CSS, soit 2,91 fois le temps réel au final.
- Les quatre MP4 complets de cette comparaison contrôlée ont la même empreinte SHA-256, avec
  6 502 images et 10 161 paquets audio. Aucun décalage mesuré face au WAV en cinq points. Les
  plafonds de fréquence CPU ont baissé en cours d’export. Le projet et la chauffe influencent le débit.

## Pistes pour Windows et macOS lors de l’unification

Ces gains ont été mesurés sur Android uniquement. Conserver les deux tampons alternés des exports
vidéo desktop, les pipes du processus FFmpeg et le choix d’encodeur propre à chaque plateforme.

1. Comparer `blur_single` à la passe générale sous DX12 ou Vulkan sur Windows et Metal sur macOS.
   Contrôler aussi les images où un fondu, une incrustation avec chroma key ou un changement de
   cadrage impose de revenir à la passe générale.
2. Mesurer le coût du calcul YUV face aux transferts RGBA et à la conversion CPU avec le même
   encodeur. Garder la sonde VideoToolbox et le repli logiciel sur macOS. Vérifier les couleurs,
   le bord droit, la dernière image, les sorties transparentes et la synchronisation audio. Une
   largeur de 1080 pixels emprunte la voie YUV et une largeur non multiple de 8 teste le repli.
3. Comparer le temps depuis le bouton Export avec et sans `transition-all duration-300` dans le
   moniteur desktop. Mesurer aussi le moteur seul pour distinguer le coût de WebView2 ou WKWebView.
   Utiliser les mêmes médias et réglages en release, sur matériel physique pour évaluer la chauffe.
