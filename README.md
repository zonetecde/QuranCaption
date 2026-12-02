# Quran Caption V4

Quran Caption est un éditeur vidéo pour la récitation et les sous-titres.
La V4 démarre avec une fenêtre Qt Quick en C++ et QML.

## Compilation sur Windows

Dans VS Code, ouvrir le dossier QuranCaption et sélectionner **Lancer Quran Caption** dans
**Exécuter et déboguer**. F5 compile et lance la fenêtre. Ce profil recharge le QML à chaque
enregistrement. Après une modification C++, arrêter la session puis relancer avec F5.

Utiliser Qt 6.8 ou une version Qt 6 compatible plus récente avec le kit MSVC x64 et le module Qt Multimedia,
CMake 3.21 ou plus récent et Ninja. Ouvrir un terminal développeur Visual Studio
x64 et ajouter le dossier `bin` du kit Qt au `PATH`.

```powershell
qt-cmake -S . -B build -G Ninja
cmake --build build
.\build\qurancaption.exe
```

## Premiers montages

Dans un projet, ouvrir **Media Bin → Import media**. Sélectionner un média, puis utiliser
**Insert at playhead** ou le déposer sur la timeline à la souris. Glisser le corps du clip
pour le déplacer et ses bords pour le rogner. Sur un clip lié, le clic droit ou l’appui long
ouvre le menu **Unlink**. Espace lance ou met en pause la lecture. Entrée insère le média sélectionné.

Le kit Qt Android ARM64 doit aussi inclure Qt Multimedia.

## Langues de l’interface

L’anglais est la seule langue de l’interface pour l’instant. Utiliser des identifiants stables,
par exemple `project.new` avec `qsTrId()` en QML et `qtTrId()` en C++. Le texte anglais se modifie
dans la balise `<translation>` de `i18n/QuranCaption_en.ts`. Un identifiant peut être réutilisé
si le sens est le même. Recompiler le projet après une modification du catalogue.

Le dossier [docs/v4](docs/v4/README.md) contient les décisions de conception et la
feuille de route. Les références Git de la V3 et de Minbar y sont consignées.
