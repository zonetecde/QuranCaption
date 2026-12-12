# Moteur vidéo V4 — point de reprise

## Branches et sources

| Référence Git | Rôle |
| --- | --- |
| `qc/v4` | Intégration desktop issue de `main`. Windows et macOS partagent le lecteur et l'export. Commande habituelle `npm run tauri dev`. |
| `mobile-qc/v4` | Branche locale Android, publiée sous `origin/mobile-qc-v4`. Base `origin/mobile-qc` à `076339fc`. Projets existants, bibliothèque, éditeur et export habituels. |
| `poc/wgpu-android`, `5e33db01` | Prototype local testé sur Xiaomi 12 (2201123G). Paquet `com.qurancaption.wgputest`, projet de démonstration, panneau expérimental. |
| `poc/wgpu-desktop`, `6aa50bbe` | Prototype local Windows. Les scénarios de comparaison Svelte et les outils de mesure sont dans `scripts/wgpu-*` et `src-tauri/src/native_preview/tests.rs`. |

Dans le dépôt principal, `git worktree list` donne les chemins exacts. Sur le poste de développement,
les trois autres dossiers se trouvent sous `%USERPROFILE%\.codex\worktrees\`, respectivement
`qc-v4-mobile\qurancaption`, `qc-wgpu-android\qurancaption` et `qc-wgpu-desktop\qurancaption`.
Les prototypes sont conservés localement. `v4` est le projet C++/Qt distinct.
GitHub refuse le nom `mobile-qc/v4` à cause de la branche existante `mobile-qc`. Depuis le
worktree mobile, la cible de publication explicite est `git push origin HEAD:mobile-qc-v4`.
Sur un clone neuf, utiliser `origin/mobile-qc-v4` pour comparer les versions distantes.

## Du projet aux pixels

Le format reste celui de V3. Les objets Svelte portent les modifications et l'historique
(`ProjectHistoryManager`). Les commandes Tauri transportent une description de la scène.
Les types sérialisés dans `src-tauri/src/native_preview/` font foi à la réception.

1. Dans `src/lib/components/projectEditor/videoPreview/`, `nativeProject.ts` transforme la
   timeline en `ProjectMedia` et `Settings`. Les clips utilisent les **secondes** pour `start`,
   `end` et `offset`. Tenir compte du début visuel des clips en transition. Le paramètre facultatif
   `ProjectContent.foreground` référence un asset et stocke la couleur, le seuil, la douceur,
   la réduction du vert, l'opacité, l'échelle et les décalages X/Y.
2. `nativeCaptions.ts` et `nativeDecorations.ts` résolvent les cibles, surcharges, segments,
   traductions, WBW, éléments personnalisés et images clés en `Caption`, `Row` et `Run`.
   Leurs temps, les plages d'export et les durées des transitions sont en **millisecondes**.
   `size` désigne le repère logique des styles et `output` la résolution des images produites.
3. `NativePreview.svelte` transmet la zone visible en pixels physiques (`devicePixelRatio`),
   puis les actions `view`, `load`, `captions`, `settings`, `toggle`, `seek`, `status` et `stop`
   à `native_preview`. `mod.rs` gère le lecteur et `player.rs` pilote décodage, horloge audio,
   pause et position. Le retour d'état déplace le curseur. L'interface transparente conserve
   clics, sélection, poignées et grille. Le texte visible de la vidéo est rendu en Rust.
4. `media.rs` décode les sources en RGBA via FFmpeg. `Layers` alimente trois entrées GPU
   pour le fond, l'incrustation et le deuxième fond pendant un fondu enchaîné.
   `gpu.rs` et `scene.wgsl` composent les textures, le chroma key et les effets.
   `fonts.rs`, `text.rs` et `text.wgsl` assurent le [rendu des textes](system-font-export.md).
   La prévisualisation présente la surface. L'[export](video-export.md) réutilise le dessin
   sur une texture hors écran, avec sa propre cadence et sa propre résolution.

## Adaptations par système

- **Windows** — `prepare` configure la transparence et la fenêtre native derrière WebView2.
  wgpu essaie DX12 puis Vulkan. `platform.rs` lance FFmpeg/FFprobe et alimente Rodio en PCM.
- **macOS** — `macos.rs` insère une `NSView` sous WKWebView sur le thread AppKit.
  La surface Metal possède la vue jusqu'à sa destruction. Préserver la transparence de Wry
  (`macos-private-api` et `macOSPrivateApi`). Le décodage et l'audio suivent le chemin desktop.
- **Android** — `src-tauri/plugins/android-media/` relie `src/mobile.rs` à
  `android/src/main/java/com/qurancaption/androidmedia/AndroidMediaPlugin.kt`.
  Les callbacks `SurfaceHolder` transmettent la `SurfaceView` à `platform.rs` par JNI.
  `ANativeWindow` porte la surface Vulkan. Attendre la fin du travail GPU avant de relâcher
  la fenêtre. `RETIRED` et l'événement `qc-surface` gèrent sa recréation. Le rectangle est
  recalé sur la partie visible. `commands/android_media.rs` pilote ExoPlayer dans
  `src-tauri/gen/android/app/src/main/java/com/qurancaption/MainActivity.kt`.
  FFmpegKit utilise des FIFO privés non bloquants. Les URI `content://` sont importées en cache.

## Réutiliser le code Xiaomi et unifier

Partir de `mobile-qc/v4` pour le parcours réel. Pour retrouver un comportement de référence,
comparer depuis le dépôt commun, sans basculer le worktree principal.

~~~sh
git diff poc/wgpu-android mobile-qc/v4 -- src-tauri/src/native_preview src-tauri/plugins/android-media
git diff qc/v4 mobile-qc/v4 -- src-tauri/src/native_preview src/lib/components/projectEditor/videoPreview src/routes/exporter
~~~

La démo Android utilise `npm run apk:wgpu`, `scripts/wgpu-media.mjs`, `VITE_QC_WGPU` et
l'action `export` de la commande `native_preview`. Garder ces éléments hors du parcours réel. L'APK d'intégration
a été compilé avec `npm run android:build -- --debug --apk --target aarch64 --ci`.
Pour isoler l'essai, le suffixe debug `.debug` est devenu `.v4test` temporairement dans
`src-tauri/tauri.android.conf.json` et `src-tauri/gen/android/app/build.gradle.kts`.
Les deux fichiers ont retrouvé leur configuration habituelle après la compilation.
Vérifier l'identifiant de l'APK avant de remplacer une installation existante.

Les deux intégrations contiennent encore des copies distinctes du moteur. Comparer les contrats
avant de partager `media`, `gpu`, `text`, les shaders et `export`. Préserver les adaptateurs de
surface, d'E/S, de publication et de cycle de vie. Le desktop gère plusieurs fenêtres, pagine
les sous-titres par tranches de 10 s et attend `presented` pour la révision demandée.
Android a un lecteur global et transmet l'ensemble des sous-titres. Le validateur CSS, le décor `overlay-svg`, le repli sur Hafs pour les glyphes arabes manquants,
la correction du cache de polices et les optimisations de la timeline desktop restent à rapprocher
de la branche mobile. Conserver dans l'autre sens l'adaptation des URI, la reprise de surface,
le pont IPC et la gestion des sessions FFmpegKit.

## Limites

Le premier plan est une incrustation globale. Une timeline vidéo multipiste arbitraire reste à
concevoir. wgpu compose les images, mais le décodage et le transfert des pixels à l'encodeur
impliquent encore la mémoire CPU. L'interface dépend du WebView de chaque système. Vérifier
les gros projets, la mémoire et la reprise après interruption sur matériel réel. Linux ne
dispose pas des commandes natives V4 dans `src-tauri/src/lib.rs` et `src-tauri/src/app/invoke.rs`.

Pour retrouver le comportement historique des composants Svelte de V3, consulter
`git show 57963379:documentations/rendering.md`. Les validations déjà effectuées et les
diagnostics des appareils sont regroupés dans [Export et vérifications](video-export.md).
