# Quran Caption V4

Quran Caption est un éditeur vidéo pour la récitation et les sous-titres.
La V4 démarre avec une fenêtre Qt Quick en C++ et QML.

## Organisation du code

- `src/` contient le code C++ du projet, des médias, des sous-titres et de l’export.
- `qml/` contient la fenêtre principale et les composants de l’éditeur, de la timeline, des
  sous-titres et de l’export. Les composants partagés sont dans `qml/components/`.

## Compilation sur Windows

Dans VS Code, ouvrir le dossier QuranCaption et choisir un profil dans **Exécuter et déboguer**.
Les deux profils ferment d’abord l’instance de développement de ce dossier pour libérer son exécutable.

- **Quran Caption — QML direct** avec **Ctrl+F5** compile les changements puis lance
  l’application sans débogueur. Laisser la fenêtre ouverte et enregistrer les fichiers QML ou
  JavaScript sous `qml/` pour recharger l’interface. Le rechargement recrée la fenêtre et garde
  le projet ouvert.
- **Quran Caption — Compiler et déboguer** avec **F5** compile les changements puis lance
  l’application avec le débogueur.

Utiliser Qt 6.8 ou une version Qt 6 compatible plus récente avec le kit MSVC x64 et le module Qt Multimedia,
CMake 3.21 ou plus récent et Ninja. Ouvrir un terminal développeur Visual Studio
x64 et ajouter le dossier `bin` du kit Qt au `PATH`.

```powershell
qt-cmake -S . -B build -G Ninja
cmake --build build
.\build\qurancaption.exe
```

## Vérifications avant un commit

Pour activer le hook versionné dans un nouveau clone, lancez
`git config --local core.hooksPath .githooks` depuis le dépôt.

Le hook vérifie les espaces et les marqueurs de conflit du diff indexé. Il compile ensuite
l’application avec les fichiers locaux et exécute toute la suite CTest. Sous Windows, il
réutilise le script de compilation de VS Code. Sur les autres postes, `qt-cmake`, Ninja et
CTest doivent être disponibles dans le `PATH`.

## Premiers montages

Dans un projet, ouvrir **Media Bin → Import media**. Sélectionner un média, puis utiliser
**Insert at playhead** ou le déposer sur la timeline à la souris. Glisser le corps du clip
pour le déplacer et ses bords pour le rogner. Sur un clip lié, le clic droit ou l’appui long
ouvre le menu **Unlink**. Espace lance ou met en pause la lecture. Entrée insère le média sélectionné dans **Video Editor**.

Dans **Subtitles Editor**, placez le curseur à la fin de la phrase. Pour une récitation,
choisissez une sourate et un verset, puis utilisez ↑ et ↓ pour ajuster la sélection de mots.
Entrée ajoute le sous-titre. **Presets** propose entre autres la basmala (B) et l’istiʿādha (A).
Dans un projet vidéo à sous-titrer, composez un sous-titre avec du texte,
des citations et des passages coraniques. **Import SRT** ajoute une piste éditable.

Les nouveaux sous-titres commencent à la fin du précédent. Après une pause, appuyez sur **S**
(**Mark Next Subtitle Start**) pour marquer le début du prochain sous-titre au curseur et laisser un vide.
Dans **Translations**, sélectionnez un sous-titre dans la timeline pour éditer ses traductions.
Dans **Navigation**, M ouvre les repères et Alt+← ou Alt+→ saute au repère ou à la coupe voisine.
I et O marquent une plage temporaire.

**Export** publie le MP4 complet ou la plage marquée et exporte aussi les sous-titres ou
les chapitres. Dans **Video Editor → Program Monitor**, **Export Frame** enregistre l’image
et le texte du curseur en PNG à la résolution du projet.

Pour accélérer l’export MP4 sur Windows, installez FFmpeg à côté de l’exécutable ou dans le
PATH. L’export hors ligne essaie Quick Sync puis libx264. Le chemin Qt reste disponible
comme repli et sur Android.

## Compilation sur Android ARM64

Configurer les variables `$QtAndroid` et `$QtHost` avec les chemins des deux kits Qt de même
version et définir `ANDROID_SDK_ROOT`. Installer Qt Multimedia pour Android et rendre CMake,
Ninja et un JDK disponibles.
Le build ARM64 a été vérifié avec Qt 6.10.3 et le NDK 27.2.12479018.

```powershell
$Ndk = Join-Path $env:ANDROID_SDK_ROOT 'ndk/27.2.12479018'
& "$QtAndroid/bin/qt-cmake.bat" -S . -B build/android -G Ninja `
    "-DQT_HOST_PATH=$QtHost" "-DANDROID_SDK_ROOT=$env:ANDROID_SDK_ROOT" `
    "-DANDROID_NDK_ROOT=$Ndk" -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-28
cmake --build build/android --target apk
```

L’APK de débogage se trouve dans `build/android/android-build/build/outputs/apk/debug/`.

## Langues de l’interface

L’anglais est la seule langue de l’interface pour l’instant. Utiliser des identifiants stables,
par exemple `project.new` avec `qsTrId()` en QML et `qtTrId()` en C++. Le texte anglais se modifie
dans la balise `<translation>` de `i18n/QuranCaption_en.ts`. Un identifiant peut être réutilisé
si le sens est le même. Recompiler le projet après une modification du catalogue.

Le dossier [docs/v4](docs/v4/README.md) contient les décisions de conception et la
feuille de route. Les références Git de la V3 et de Minbar y sont consignées.
