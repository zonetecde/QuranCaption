# Quran Caption V4

Éditeur vidéo en C++ et Qt Quick qui réunit Quran Caption et Minbar Caption. Les parcours
**Récitation du Coran** et **Vidéo à sous-titrer** utilisent le même projet et la même
timeline. La disposition des panneaux s’adapte au bureau et au tactile.

## Repères de développement

- Le format effectivement lu et écrit se trouve dans [le stockage du projet](src/project/storage/).
  Les temps des clips sont des microsecondes entières, début inclus et fin exclue.
  Les liens audio/vidéo relient les occurrences de la timeline.
- L’aperçu et l’export s’appuient sur [la composition](src/composition/).
  Sur Windows, l’export MP4 peut utiliser FFmpeg placé près de l’exécutable ou dans le
  `PATH`. Il essaie Quick Sync puis libx264. Qt Multimedia prend le relais si nécessaire
  et assure l’encodage sur Android.
- Pour les fonctionnalités historiques, suivre la démarche décrite dans [AGENTS.md](AGENTS.md).
  Pour un comportement propre à l’ancienne application Android, le repère Git est
  `e5326d6adbe18e7417b060c5e919121e7624e8ab`. Pour Minbar Caption, le repère dans
  son dépôt est `ffa8654daa1ce1281262acf8aab4691e32bf1bec`.

Parmi les objectifs produit figurent le montage Hifz (répétitions et pauses), l’échange
de projets avec médias embarqués ou relocalisables, une galerie de styles propre à la V4
et Quran ID pour les signets, notes privées et réflexions publiées sur demande. Pour les
longs montages sur mobile, dimensionner le traitement pour les appareils à 4 Go de RAM
et vérifier la cohérence des sous-titres et des effets entre aperçu et export.

## Compiler et tester sur Windows

Utiliser un terminal développeur Visual Studio x64, CMake 3.21+, Ninja et un kit Qt
MSVC x64 6.8+ avec Quick, Quick Controls 2, Multimedia (en-têtes privés inclus),
Linguist Tools, Concurrent, Network et Qt Test pour les tests. Ajouter le `bin` du kit au `PATH`.

```powershell
qt-cmake -S . -B build -G Ninja -DBUILD_TESTING=ON
cmake --build build
ctest --test-dir build --output-on-failure
.\build\qurancaption.exe
```

Dans VS Code, **Quran Caption — QML direct** (Ctrl+F5) recharge l’interface à
l’enregistrement et **Quran Caption — Compiler et déboguer** (F5) lance le débogueur.
Les scripts utilisent Qt 6.10.3 dans `%LOCALAPPDATA%\QuranCaptionDev\Qt\6.10.3\msvc2022_64`.
Pour activer le hook qui vérifie le diff indexé, compile et lance CTest, exécuter
`git config --local core.hooksPath .githooks`.

## Compiler pour Android ARM64

Définir `$QtAndroid` et `$QtHost` avec les chemins des kits Qt Android et hôte de même
version, et `ANDROID_SDK_ROOT` avec le chemin du SDK. Installer les modules Qt nécessaires,
Ninja, CMake et un JDK. La configuration télécharge des dépendances natives et leurs notices.
La configuration ARM64 de référence utilise Qt 6.10.3 et le NDK 27.2.12479018.

```powershell
$Ndk = Join-Path $env:ANDROID_SDK_ROOT 'ndk/27.2.12479018'
& "$QtAndroid/bin/qt-cmake.bat" -S . -B build/android -G Ninja `
    "-DQT_HOST_PATH=$QtHost" "-DANDROID_SDK_ROOT=$env:ANDROID_SDK_ROOT" `
    "-DANDROID_NDK_ROOT=$Ndk" -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-28
cmake --build build/android --target apk
```

L’APK de débogage se trouve dans `build/android/android-build/build/outputs/apk/debug/`.
Le guide de [l’alignement local Android](src/segmentation/android/README.md) décrit les
ABI prises en charge, les modèles téléchargés et la reconstruction du moteur natif.

## Banc d’essai d’export

Copier [le banc d’essai](docs/v4/examples/export-benchmark/) dans un dossier temporaire.
Depuis cette copie, générer les médias avec `python assets/make_fixture.py` (Pillow et FFmpeg
avec libx264 et libass). Sur Windows, placer aussi ffprobe dans le `PATH` et lancer
`python windows/benchmark.py --durations 60 600`. Pour construire le prototype Android,
définir `JAVA_HOME` et `ANDROID_HOME` (SDK 36, Build Tools 36.0.0), puis lancer
`.\android\build-apk.ps1`.

## Licences et attributions

[Licence du projet](LICENCE) · [Conditions d’utilisation de la marque](BRANDING.md) ·
[Polices coraniques](assets/quran/FONT-NOTICES.md) · [Inter](assets/ui/Inter-OFL.txt) ·
[Material Symbols](assets/material-symbols-LICENSE.txt).
Le texte Simple Minimal 1.1 provient du [Tanzil Project](https://tanzil.net).
Son attribution accompagne le [corpus distribué](assets/tanzil-simple-minimal-1.1.json).
Pour une distribution, vérifier les licences de la configuration Qt, des codecs et des
ressources effectivement embarqués.
