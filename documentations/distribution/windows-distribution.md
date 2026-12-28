# Distribution Windows V4

Cette mesure décrit l’étape des outils multimédias. La [phase suivante](quran-resources.md) mesure
le retrait des ressources coraniques et le coût complet du premier lancement.

## Segmentation V4

Les mesures ci-dessous précèdent la suppression des moteurs Python. Les manifestes Tauri ne
distribuent plus leur environnement ni leurs ressources. Les dix fichiers de QuranReciteToText
occupent 107 952 861 octets après préparation sur Windows x64. La taille du nouvel installateur
reste à mesurer sur un paquet signé. Voir les [contrôles et limites](../providers.md).

## Contenu de l'installateur de référence

L'installateur NSIS x64 de référence, compilé au commit `7a85120fd` avec les outils du workflow de
publication, fait 353 226 438 octets. La publication
[QC-3.8.81](https://github.com/zonetecde/QuranCaption/releases/tag/QC-3.8.81) fournit pour
comparaison un installateur Windows de 350 070 208 octets. Tauri 2 réutilise le même installateur
comme charge utile de mise à jour. `latest.json` désigne son URL et contient sa signature. Les mises
à jour restent des téléchargements complets.
[Format des mises à jour Tauri](https://v2.tauri.app/plugin/updater/#build).

| Contenu de référence                            |                                    Taille avant compression NSIS | Utilité et origine                                                                                                                                                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ffmpeg.exe`                                    |                                                    231 078 400 o | Décodage, aperçu, export, traitement audio, segmentation, post-traitement de téléchargements. Build Windows complet de [Gyan](https://github.com/GyanD/codexffmpeg/releases/tag/9.1), présent dans le workflow avant externalisation. |
| `ffprobe.exe`                                   |                                                    230 862 848 o | Métadonnées média, durée, dimensions et lecture des flux. Même archive Gyan.                                                                                                                                                          |
| `yt-dlp.exe`                                    |                                                     23 634 477 o | Téléchargements des sites pris en charge. Exécutable [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.06), avec Python et EJS intégrés.                                                                                 |
| Exécutable Quran Caption                        |                                                    216 840 192 o | Rust/wgpu et application Svelte, avec les ressources frontend intégrées par Tauri.                                                                                                                                                    |
| Ressources statiques QPC1 et QPC2               |                           50 249 942 o + 100 008 801 o en source | Polices et jeux de glyphes coraniques utilisés par l'éditeur et le moteur.                                                                                                                                                            |
| Lectures coraniques et traductions statiques    | 35 986 084 o de riwayat et 37 631 244 o de traductions en source | Corpus versionnés, disponibles hors ligne.                                                                                                                                                                                            |
| Ressources Python                               |                                                    102 145 825 o | Scripts, index, références et DLL d'exécution de la segmentation locale. Python, les paquets pip et les poids des modèles ont leur propre installation à la demande.                                                                  |
| Corpus de développement `quran_transcript_data` |        34 526 661 o, inclus dans les ressources Python ci-dessus | Données sources inutilisées à l'exécution. Les index utilisés se trouvent dans les répertoires propres aux moteurs.                                                                                                                   |
| Cartes promotionnelles                          |                                    1 768 212 o pour les deux PNG | Ressources du compositeur natif, déjà incluses dans l'exécutable par `include_bytes!`.                                                                                                                                                |

Les tailles des actifs statiques sont comprises dans le périmètre de l'exécutable et ne s'ajoutent
pas à sa taille. Le build Windows conserve les polices, les corpus utilisés et les données de
segmentation réellement lues, notamment pour le hors ligne. La configuration Windows exclut les
trois exécutables multimédia, le corpus de développement, la documentation du Multi-Aligner et les
copies supplémentaires des cartes promotionnelles. WebView2 reste fourni par le système ou obtenu
via le bootstrapper NSIS.

## Mesures Windows x64

| Fichier ou transfert                                           |     Référence | Distribution allégée |
| -------------------------------------------------------------- | ------------: | -------------------: |
| Installateur NSIS                                              | 353 226 438 o |        198 593 677 o |
| Charge utile du mécanisme de mise à jour                       | 353 226 438 o |        198 593 677 o |
| Fichier de signature produit par la CLI de test                |         472 o |                472 o |
| Ressources Python présentes dans l'installateur, décompressées | 102 145 825 o |         67 277 306 o |

Les deux installateurs ont été compilés avec le même profil NSIS x64 et une clé de vérification
locale. La mise à jour suivante économise 154 632 761 octets (43,78 %) tant que les composants
installés restent compatibles. Le manifeste de test Windows seul mesure 671 octets. Le manifeste
publié pour QC-3.8.81 mesure 5 457 octets et couvre plusieurs plateformes.

Sur une machine vierge, le total est de 274 046 632 octets pour le montage, 297 681 109 octets avec
yt-dlp si un moteur JavaScript est déjà disponible, ou 342 041 411 octets avec les trois paquets.
Ces totaux couvrent le logiciel et les outils multimédias. WebView2, Python et les modèles de
segmentation peuvent ajouter leurs propres téléchargements selon la machine et les fonctions
utilisées.

## Installation et mise à jour des outils

Au démarrage, le résolveur vérifie les outils gérés et les exécutables accessibles par le PATH
Windows. Pour FFmpeg, il vérifie les encodeurs et filtres requis. Le panneau **Outils multimédias**
permet d'installer, de vérifier ou de réparer les composants. FFmpeg et FFprobe sont nécessaires à
l'édition vidéo. yt-dlp et le moteur JavaScript servent aux téléchargements. Le résolveur réutilise
un Deno compatible ou Node.js 22 et versions ultérieures.

Le catalogue initial fixe les versions et les SHA-256 dans l'application signée. Chaque
téléchargement utilise HTTPS et vérifie la taille et la somme de l'archive, puis celles de chaque
exécutable extrait. Seuls les exécutables attendus sont écrits sur disque. Pour FFmpeg, un encodage
H.264 court suivi d'une lecture par FFprobe vérifie aussi le couple installé. Chaque paquet est
préparé dans son dossier définitif sous `%APPDATA%/com.qurancaption/v4/media-tools`. L'installateur
réserve un fichier `receipt.json` vide en accès exclusif avant le téléchargement. Il le remplit et
le ferme après les vérifications. Le résolveur peut alors lire le reçu et utiliser le paquet, même
si Windows bloque le renommage du dossier. Le PATH du système reste intact. Le prochain appel natif
résout les nouveaux outils dans la même session. La somme des fichiers gérés est revérifiée au
premier usage dans chaque processus et lorsque leurs métadonnées changent.

Un verrou Windows empêche deux processus de publier le même composant à la fois. Une tentative
interrompue laisse les paquets prêts utilisables. Le dossier partiel est écarté et nettoyé à la
tentative suivante. Le téléchargement redémarre alors au début du composant. Une version en service
reste disponible pendant une mise à jour. Après publication, la dernière version fonctionnelle
précédente est conservée pour faire face à une corruption. La détection et l'usage des outils
installés ne nécessitent aucune connexion. Les quatre exécutables initiaux occupent 586 995 021
octets sur disque avec tous les composants. La version de secours peut augmenter cette empreinte.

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

## Vérifications Windows

L'essai a utilisé un installateur NSIS x64, un identifiant d'application distinct et un compte non
élevé. Un PATH limité aux répertoires Windows a permis de démarrer sans outils détectés, puis de
télécharger les trois paquets depuis l'interface. FFprobe a relu le média dans la même session.
L'aperçu natif a présenté les images demandées avant et après un déplacement dans la timeline. Le
MP4 d'essai contient 48 images H.264 et une piste AAC.

Le redémarrage avec le réseau du gestionnaire bloqué a permis de relire et d'exporter le média. Une
réinstallation en échec a conservé les outils. Une modification d'un octet de FFprobe a provoqué son
rejet. Le bouton de réparation a rétabli le couple et supprimé un répertoire de préparation partiel.
Un essai avec le PATH normal et sans outils gérés a détecté FFmpeg, FFprobe et un moteur JavaScript
compatibles, ainsi qu'un yt-dlp trop ancien.

La mise à jour Tauri signée de la version de test 3.8.84 à 3.8.85 a téléchargé le NSIS depuis le
serveur local. Les chemins, les SHA-256 et les dates de modification des quatre exécutables gérés
sont restés identiques. La nouvelle version a exporté le même MP4 et téléchargé un média synthétique
avec yt-dlp, puis l'a converti en MP3 avec FFmpeg. Le fichier final conserve l'identifiant du lot
avec un titre et un dossier longs.

Le contrôle Svelte ne remonte aucun diagnostic. Les 1 260 tests TypeScript et les deux tests Rust
ciblés passent. Un catalogue signé avec la CLI Tauri a également été vérifié avec la clé de test.
Une modification de ses octets a invalidé la signature.

## Autres plateformes

Sur macOS, les deux exécutables sont installés avec l’application. Le script
`scripts/distribution/macos-media.sh` prépare les archives autonomes Tyrrrz pour Apple Silicon et
Intel. Il contrôle leur SHA-256, l’architecture, les liaisons à Homebrew, la signature locale et
l’exécution avant le packaging. Au lancement, l’application vérifie FFmpeg et FFprobe. En cas de
problème, elle indique comment les réinstaller et permet de refaire le contrôle.

Les DMG ARM et Intel publiés pour QC-3.8.81 font 247,35 et 297,85 Mo. Leurs archives de mise à jour
font respectivement 247,42 et 299,08 Mo. Pour séparer les outils du bundle, il faudrait les
distribuer signés et notariés et valider leur exécution avec Gatekeeper sur les deux architectures.
[Documentation Apple sur la notarisation](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution).

L'édition Android continue d'utiliser FFmpegKit 8.1.7, MediaCodec et ses ressources propres. Linux
conserve sa configuration de distribution actuelle.
