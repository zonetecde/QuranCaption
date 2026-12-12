# Moteur vidéo V4 — point de reprise

## Socle commun

`qc/v4` réunit le moteur desktop de `fac8dcd5` et les adaptations Android de `84a05b3f`
(`origin/mobile-qc-v4`). Les prototypes `5e33db01` et `6aa50bbe` restent des références
historiques. Aucun checkout secondaire n'est nécessaire pour compiler.

- `src/lib/platform/capabilities.ts` utilise `TAURI_ENV_PLATFORM` fourni à Vite par Tauri.
  Les contrôles de fenêtre, Discord et la mise à jour native sont réservés au desktop.
  L'alias Android de `@tauri-apps/api/path` délègue la résolution des répertoires à une
  commande asynchrone pour éviter un blocage de la WebView. `platform/files.ts` importe
  les URI de fichiers sélectionnés avant leur utilisation dans le projet.
- `src/lib/runes/display.svelte.ts` expose les dimensions, l'orientation et le mode compact
  sous 1024 px (seuil Tailwind `lg`). Le clavier modifie la hauteur visible. L'accueil
  et la disposition de l'éditeur vidéo utilisent les classes responsives. La clé de
  l'éditeur reste l'identifiant du projet. Les proportions mobiles et les largeurs desktop
  coexistent dans les préférences et ne changent pas le format des projets.
- Le premier APK conserve les écrans communs. Les interactions tactiles spécifiques,
  les autres dispositions d'éditeur et la coordination de l'export mobile restent à porter.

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
  Les callbacks `SurfaceHolder` transmettent la `SurfaceView` à `native_preview/android.rs` par JNI.
  `ANativeWindow` porte la surface Vulkan. Attendre la fin du travail GPU avant de relâcher
  la fenêtre. `RETIRED` et l'événement `qc-surface` gèrent sa recréation. Le rectangle est
  recalé sur la partie visible. `commands/android_media.rs` pilote ExoPlayer dans
  `src-tauri/gen/android/app/src/main/java/com/qurancaption/MainActivity.kt`.
  FFmpegKit utilise des FIFO privés non bloquants. Les fichiers choisis via `content://` sont copiés dans le stockage privé du projet.

Le lecteur partage la pagination par tranches de 10 s et attend la révision `presented`
avant d'actualiser le curseur. Le registre conserve une entrée par fenêtre desktop et une
seule pour `main` sur Android. Après `qc-surface`, la nouvelle surface reçoit la vue,
les médias, les sous-titres et le curseur courant. Le paysage est autorisé en plein écran
pour les projets horizontaux, comme dans l'application mobile de référence.

## Vérifier une même révision sans release

Le workflow manuel `.github/workflows/validate-v4.yml` utilise le même `github.sha` sur les
quatre runners. Il compile en debug Windows x64, macOS Apple Silicon et Intel sans bundle,
et conserve l'APK Android ARM64 sept jours. Aucun secret de publication, tag ou export vidéo.
Le workflow macOS autonome reste disponible pour les tests du DMG, de Metal et des codecs.

Pour une validation locale, utiliser le même commit sur chaque machine et installer les
dépendances avec `npm ci`. Lancer la CLI Tauri depuis la racine pour qu'elle fournisse la
plateforme lors de la génération du frontend. Ne pas réutiliser un dossier `build/` desktop
pour Android.

| Cible | Commande |
| --- | --- |
| Windows ou macOS natif | `npm run tauri -- build --debug --no-bundle --ci` |
| Android depuis Windows | `npm run android:build -- --debug --apk --target aarch64 --ci` |
| Android depuis Linux | `npm run tauri -- android build --debug --apk --target aarch64 --ci` |

Android utilise Java 17, le SDK 36, `NDK_HOME` (27.2.12479018 sur le poste Xiaomi) et la
cible Rust `aarch64-linux-android`. Conserver le même suffixe debug `.unified` dans
`tauri.android.conf.json` et `gen/android/app/build.gradle.kts`. `tauri-utils` 2.9.0
reconnaît ce champ. L'APK `com.qurancaption.unified` possède son propre stockage, distinct
de `com.qurancaption`, `com.qurancaption.v4test` et `com.qurancaption.wgputest`.

### Première validation sur Xiaomi 12, Android 15

Le 12 décembre 2026, l'APK isolé de `8d816cc8` a permis de choisir le français, d'importer
deux archives via le sélecteur Android, de lire et mettre en pause Al-Jumu'ah, de sauter
de 10 s et de vérifier une modification du premier plan, son annulation, son rétablissement
et sa persistance après réouverture. Android a signalé une piste AudioTrack active et non
muette. Les deux projets sont restés disponibles après mise à jour de l'APK.

Avec `3b21e3ae`, le plein écran utilise la prévisualisation intégrée sur Android.
L'appel Tauri `setFullscreen` est réservé aux plateformes disposant des contrôles de fenêtre.
La page et les commandes tiennent compte des marges `safe-area-inset-*` de la WebView.
Le projet horizontal a conservé le curseur à 15,054 s après rotation et retour, avec texte
arabe et traduction française visibles. Le projet vertical est resté à 13,85 s.
Le téléphone était hors ligne. Les polices Bodoni MT et Futura PT étaient absentes.

Pour les changements suivants, privilégier les tests unitaires et Chromium à différentes
dimensions. Reprendre sur appareil uniquement les scénarios affectés par une modification
des intégrations natives, des gestes, du clavier ou des performances. Regrouper les
changements avant de compiler. Prévoir une passe complète à la fin de l'unification.

## Limites

Le premier plan est une incrustation globale. Une timeline vidéo multipiste arbitraire reste à
concevoir. wgpu compose les images, mais le décodage et le transfert des pixels à l'encodeur
impliquent encore la mémoire CPU. L'interface dépend du WebView de chaque système. Vérifier
les gros projets, la mémoire et la reprise après interruption sur matériel réel. Linux ne
dispose pas des commandes natives V4 dans `src-tauri/src/lib.rs` et `src-tauri/src/app/invoke.rs`.

Pour retrouver le comportement historique des composants Svelte de V3, consulter
`git show 57963379:documentations/rendering.md`. Les validations déjà effectuées et les
diagnostics des appareils sont regroupés dans [Export et vérifications](video-export.md).
