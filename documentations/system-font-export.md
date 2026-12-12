# Polices du moteur natif

Le [lecteur](rendering.md) et l'[export](video-export.md) résolvent les polices dans
`src-tauri/src/native_preview/fonts.rs`. La description du sous-ensemble HarfBuzz utilisé par
les captures DOM de V3 reste disponible via `git show 57963379:documentations/system-font-export.md`.

- Les segments construits par `src/lib/render/nativeCaptions.ts` associent texte, direction, famille et styles.
  Préserver la correspondance entre le texte encodé, la riwaya et la bonne page QPC.
  Pour les pages QPC V1/V2, `resolve` charge les ressources WOFF2 embarquées. Les pages
  Tajweed V4 en couleur viennent du cache ou du CDN, avec repli QPC V2 en cas d'échec.
  Ce repli peut modifier les couleurs. L'essai CDN est distinct des tests de polices embarquées.
- Les familles `QCImported-…` utilisent les fichiers du dossier `imported-fonts` de l'application.
  Les polices système passent par `font-kit` sous Windows et macOS, et par les sources de
  `commands/media.rs` sous Android. Préserver l'index de face des collections TTC/OTC.
  Les substitutions de polices système peuvent modifier la largeur et les sauts de ligne.
- `load` essaie les familles dans l'ordre CSS. Le cache inclut famille, graisse et italique,
  ainsi que les erreurs. Sur desktop, deux résolutions simultanées réutilisent la même face
  après lecture, sans maintenir le verrou pendant une requête réseau.
- `text.rs` façonne les glyphes avec Rustybuzz, calcule la géométrie et prépare les masques
  via tiny-skia. `gpu.rs` et `text.wgsl` composent le résultat. Les éléments Svelte servent
  aussi aux interactions et aux mesures de l'éditeur.
- Le CSS personnalisé est traduit en propriétés connues. Le moteur n'exécute pas de feuille
  de style générale. Sur desktop, `unsupportedNativeCss` dans `src/lib/render/nativeCss.ts` alimente
  l'avertissement de `Style.svelte`. Pour un ajout, suivre [les règles de style](style-json.md)
  et aligner la conversion, le validateur et la lecture Rust. Contrôler séparément le mot
  courant WBW, les surcharges de clip et les valeurs animées.

Pour diagnostiquer un écart, contrôler d'abord la famille résolue, la page, les segments et
le temps du projet. Comparer les images à la même résolution pour les propriétés statiques.
Réserver les exports courts aux transitions, au WBW et à la synchronisation audio.
