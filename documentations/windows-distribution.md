# Distribution Windows V4

## Contenu de l'installateur

L'installateur NSIS x64 de référence, compilé depuis `qc/v4` à `7a85120fd` avec les outils du
workflow de publication, fait 353 226 438 octets. La publication
[QC-3.8.81](https://github.com/zonetecde/QuranCaption/releases/tag/QC-3.8.81) fournit pour
comparaison un installateur Windows de 350 070 208 octets. Tauri 2 réutilise le même installateur
comme charge utile de mise à jour. `latest.json` désigne son URL et contient sa signature. Les mises
à jour restent des téléchargements complets.

| Contenu de référence                            |                                    Taille avant compression NSIS | Utilité et origine                                                                                                                                                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ffmpeg.exe`                                    |                                                    231 078 400 o | Décodage, aperçu, export, traitement audio, segmentation, post-traitement de téléchargements. Build Windows complet de [Gyan](https://github.com/GyanD/codexffmpeg/releases/tag/9.1), présent dans le workflow avant externalisation. |
| `ffprobe.exe`                                   |                                                    230 862 848 o | Métadonnées média, durée, dimensions et lecture des flux. Même archive Gyan.                                                                                                                                                          |
| `yt-dlp.exe`                                    |                                                     23 634 477 o | Téléchargements des sites pris en charge. Exécutable [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.06), avec Python et EJS intégrés.                                                                                 |
| Exécutable Quran Caption                        |                                                    216 840 192 o | Rust/wgpu et application Svelte, avec les ressources frontend intégrées par Tauri.                                                                                                                                                    |
| Ressources statiques QPC1 et QPC2               |                           50 249 942 o + 100 008 801 o en source | Polices et jeux de glyphes coraniques utilisés par l'éditeur et le moteur.                                                                                                                                                            |
| Récitations et traductions statiques            | 35 986 084 o de riwayat et 37 631 244 o de traductions en source | Corpus versionnés, disponibles hors ligne.                                                                                                                                                                                            |
| Ressources Python                               |                                                   Environ 102 Mo | Scripts, index, références et DLL d'exécution de la segmentation locale. Python, les paquets pip et les poids des modèles ont leur propre installation à la demande.                                                                  |
| Corpus de développement `quran_transcript_data` |        34 526 661 o, inclus dans les ressources Python ci-dessus | Données sources inutilisées à l'exécution. Les index utilisés se trouvent dans les répertoires propres aux moteurs.                                                                                                                   |
| Cartes promotionnelles                          |                                    1 768 212 o pour les deux PNG | Ressources du compositeur natif, déjà incluses dans l'exécutable par `include_bytes!`.                                                                                                                                                |

Les tailles des actifs statiques sont comprises dans le périmètre de l'exécutable et ne s'ajoutent
pas à sa taille. Le build Windows conserve les polices, les corpus utilisés et les données de
segmentation réellement lues, notamment pour le hors ligne. La configuration Windows exclut les
trois exécutables multimédia, le corpus de développement, la documentation du Multi-Aligner et les
copies supplémentaires des cartes promotionnelles. WebView2 reste fourni par le système ou obtenu
via le bootstrapper NSIS.

## Installation et mise à jour des outils

Au démarrage, le résolveur vérifie les outils gérés et les exécutables accessibles par le PATH
Windows. Pour FFmpeg, il vérifie les encodeurs et filtres requis. Le panneau **Outils multimédias**
permet d'installer, de vérifier ou de réparer les composants. FFmpeg et FFprobe sont nécessaires à
l'édition vidéo. yt-dlp et le moteur JavaScript servent aux téléchargements. Le résolveur réutilise
un Deno compatible ou Node.js 22 et versions ultérieures.

Le catalogue initial fixe les versions et les SHA-256 dans l'application signée. Chaque
téléchargement utilise HTTPS et vérifie la taille et la somme de l'archive, puis celles de chaque
exécutable extrait. Le moteur lit seulement les entrées attendues. Pour FFmpeg, un encodage H.264
court suivi d'une lecture par FFprobe vérifie aussi le couple installé. Le paquet est ensuite publié
par renommage dans `%LOCALAPPDATA%/com.qurancaption/media-tools`, sous le compte utilisateur. Le
PATH du système reste intact. Le prochain appel natif résout les nouveaux outils dans la même
session.

Un verrou Windows empêche deux processus de publier le même composant à la fois. Une tentative
interrompue laisse les paquets prêts utilisables. Le dossier partiel est écarté et nettoyé à la
tentative suivante. Le téléchargement redémarre alors au début du composant. Une version en service
reste disponible pendant une mise à jour. Après publication, la dernière version fonctionnelle
précédente est conservée pour faire face à une corruption. La détection et l'usage des outils
installés ne nécessitent aucune connexion.

| Composant                                        | Version initiale | Octets téléchargés |
| ------------------------------------------------ | ---------------- | -----------------: |
| FFmpeg et FFprobe, Gyan Full 7z                  | 9.1              |         75 452 955 |
| yt-dlp Windows x64                               | 2026.12.06       |         23 634 477 |
| Deno Windows x64, si un moteur compatible manque | 2.9.9            |         44 360 302 |

## Publier un nouveau catalogue

Le fichier `src-tauri/src/binaries/windows-media-tools.seed.json` est la référence initiale des
installations. Conserver cette référence pour reconnaître les reçus existants. Pour une nouvelle
version, préparer une copie avec une révision supérieure à celle publiée. Conserver les entrées des
composants qui ne changent pas. Utiliser une URL de version précise et vérifier les sommes publiées
par [Gyan](https://www.gyan.dev/ffmpeg/builds/), [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases)
ou [Deno](https://github.com/denoland/deno/releases), puis relever les tailles exactes et les
SHA-256 des fichiers extraits. Tester les composants sous Windows x64 avant publication.

Démarrer le workflow **Publish Windows media tools catalogue** avec le JSON vérifié. Il signe le
document avec la clé de mise à jour existante et remplace l'actif `catalogue.json` de la
prépublication `windows-media-tools`. Le flux est distinct du canal des mises à jour de
l'application. Les utilisateurs consultent le catalogue dans **Outils multimédias → Rechercher des
mises à jour**. La signature est vérifiée avec la clé publique Tauri avant de lire les URL et les
sommes. Une révision antérieure à une révision déjà connue est ignorée.

## Autres plateformes

macOS garde les exécutables dans le bundle signé. Le workflow V4 de validation utilise les binaires
statiques FFmpeg/FFprobe par architecture, vérifie leurs sommes, leurs liaisons et leur signature,
puis teste le DMG. Une séparation ultérieure pourrait réduire les téléchargements de mise à jour,
avec une distribution dédiée des exécutables signés et notariés pour Intel et ARM, et une validation
Gatekeeper sur les deux architectures. L'édition Android continue d'utiliser FFmpegKit, MediaCodec
et ses ressources propres. Linux conserve sa configuration de distribution actuelle.
