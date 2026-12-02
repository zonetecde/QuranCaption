# Quran Caption V4

Quran Caption est un éditeur vidéo pour la récitation et les sous-titres.
La V4 démarre avec une fenêtre Qt Quick en C++ et QML.

## Compilation sur Windows

Utiliser Qt 6.8 ou une version Qt 6 compatible plus récente avec le kit MSVC x64,
CMake 3.21 ou plus récent et Ninja. Ouvrir un terminal développeur Visual Studio
x64 et ajouter le dossier `bin` du kit Qt au `PATH`.

```powershell
qt-cmake -S . -B build -G Ninja
cmake --build build
.\build\qurancaption.exe
```

Le dossier [docs/v4](docs/v4/README.md) contient les décisions de conception et la
feuille de route. Les références Git de la V3 et de Minbar y sont consignées.
