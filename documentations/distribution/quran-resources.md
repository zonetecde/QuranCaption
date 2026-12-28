# Ressources coraniques et traductions V4

## Distribution Windows au 13 décembre 2026

Mesures des exécutables NSIS x64 avec le même profil et une clé de test. L’installateur est aussi le
fichier téléchargé par le programme de mise à jour. La signature de test pèse 472 octets à chaque
étape.

| Étape                                                               | Installateur ou mise à jour | Économie par rapport à l’étape précédente |
| ------------------------------------------------------------------- | --------------------------: | ----------------------------------------: |
| V4 au commit `7a85120fd`                                            |               353 226 438 o |                                         — |
| [Outils multimédias séparés](windows-distribution.md) à `d29d4f291` |               198 593 677 o |                             154 632 761 o |
| Ressources à la demande à `ae2912b52`                               |                36 921 567 o |                   161 672 110 o (81,41 %) |

L’économie cumulée atteint 316 304 871 octets (89,55 %) par mise à jour quand les ressources ne
changent pas. Il s’agit d’une compilation de mesure avec un identifiant isolé. Aucune version de
l’application n’a été publiée.

À la date de la mesure, avant compression, les dossiers QPC V1 et V2 représentaient 50 249 942 et
100 008 801 octets, les autres riwayat 35 986 084 et les traductions 37 631 244, mot à mot inclus.
Ces volumes se recoupent avec le contenu de l’exécutable. Les 204 fichiers restants de `static`
occupent 32 864 479 octets en source. Ils incluent Hafs, les données de base du Coran, les noms de
sourates, les petites polices de Basmala et IndoPak, l’interface et ses illustrations. Les
ressources Python et l’alignement local sont inchangés depuis l’étape précédente.

| Ressource                                                     | Transfert initial sans cache | Déclenchement                                                |
| ------------------------------------------------------------- | ---------------------------: | ------------------------------------------------------------ |
| Catalogue QuranEnc, catalogue Quran Caption, manifeste GitHub |       94 204 + 5 097 + 787 o | Mesure initiale, voir ci-dessous pour la fréquence actuelle  |
| QPC V2, tables et 604 pages                                   |                 98 145 004 o | Premier lancement                                            |
| QPC V1 et tables                                              |                 48 349 456 o | Première utilisation                                         |
| QPC V4 Tajweed                                                |                167 022 403 o | Sur demande, 604 pages pour permettre le hors ligne          |
| Warsh, Qaloon, Shouba, Doori, Soosi, Bazzi et Qumbul          |                  4 783 398 o | Première autre lecture, polices et correspondances comprises |
| Mot à mot en sept langues                                     |                  2 348 153 o | Première utilisation                                         |
| Traductions et tafsir                                         |         Variable par édition | Première sélection uniquement                                |

Lors de cette mesure, le démarrage ajoutait **98 245 092 octets** à l’installateur. Avec celui-ci,
compter 135 166 659 octets, 210 619 614 avec FFmpeg et FFprobe, ou 278 614 393 avec également yt-dlp
et Deno. Ces totaux additionnent les tailles des fichiers et réponses utiles observées, hors
en-têtes, éventuelle compression HTTP, reprises, WebView2, modèles IA et autres options. Les
catalogues évoluent.

## Stockage et synchronisation

Les deux éditeurs utilisent le même catalogue local. `translationCatalog.svelte.ts` regroupe les
instantanés persistants de chaque fournisseur avant de les proposer dans le modal. La
synchronisation est indépendante pour chaque origine. Un échec conserve la dernière copie valide.
L’ouverture du modal ne déclenche aucun téléchargement. **Paramètres → Ressources** indique les
versions, tailles et dates, permet l’actualisation, la réparation et la suppression des
téléchargements facultatifs.

Au démarrage, l’application revalide `qc-catalog.json` auprès de `/translations` par ETag. Une
actualisation manuelle redemande la liste complète. La date affichée change à la réception d’une
nouvelle liste valide. Hors ligne, la dernière liste reste disponible sans expiration et la fenêtre
s’ouvre sur les éditions installées. Le catalogue embarqué sert de secours. Les crédits et la
visibilité suivent l’administration. Les éditions embarquées gardent leurs empreintes et leurs
versions, y compris les CSV QuranEnc. Les nouvelles éditions sont vérifiées par empreinte lors du
téléchargement. Les drapeaux de [FlagCDN](https://flagcdn.com/) sont embarqués dans
`static/ui/flags`. `translationFlags.json` associe les langues à ces images. Un globe représente les
autres langues.

`src-tauri/src/quran_resources.rs` utilise `app_local_data_dir()/quran-resources`. Une demande
simultanée pour la même ressource partage son transfert. Les fichiers sont vérifiés avant le
remplacement atomique de `current.json`. Les ZIP et les éditions complémentaires ont une empreinte
SHA-256 fournie par leur catalogue HTTPS. Les CSV QuranEnc sont contrôlés par leur taille, leur
en-tête, leur version et leurs 6 236 références, puis leur empreinte locale protège les relectures.
Il n’y a pas de signature indépendante des manifestes. Une reprise conserve les pages QPC valides.
Une mise à jour des tables réutilise aussi les pages de la version active dont les empreintes
correspondent au nouveau pack. Une édition interrompue est téléchargée à nouveau en entier.

Les polices de la WebView, de la prévisualisation et de l’export natif proviennent de la même
installation. Les caches sont invalidés lors du remplacement. Les projets conservent leurs textes,
sélections et métadonnées indépendamment des mises à jour de la bibliothèque. Supprimer une source
ne réécrit aucun projet. Il peut falloir la réinstaller pour ajouter des passages ou rendre une
police absente.

## Publier une édition

- [QuranEnc](https://quranenc.com/en/home/api/) est la source d’origine pour le
  [catalogue](https://quranenc.com/api/v1/translations/list/) et les CSV versionnés. L’application
  utilise le miroir figé de Quran Caption. Conserver l’en-tête, le texte et les notes. Pour une
  republication, mentionner l’éditeur, QuranEnc.com et la version, conserver le contenu original et
  signaler les anomalies à la source. Une adaptation de projet ne doit pas être présentée comme une
  édition officielle. L’application n’ajoute pas automatiquement de générique à une vidéo.
- Pour une édition complémentaire, vérifier la provenance et les droits, puis ouvrir
  [Administration → Traductions](https://api.qurancaption.com/admin#translations). Choisir un
  identifiant permanent, une langue et son écriture éventuelle, un sens de lecture, un titre, un
  auteur, une URL source, une version et les droits. Vérifier les autres éditions du même auteur
  avant de publier.
- Importer un tableau JSON UTF-8 de 6 236 objets comme
  `{"sura":1,"aya":1,"translation":"…","footnotes":"…"}`. Les notes sont facultatives. L’API vérifie
  les 114 sourates, l’unicité des références, les limites et les textes vides. Une relecture
  éditoriale reste nécessaire.
- Augmenter la version à chaque modification. Le remplacement du texte exige le fichier complet.
  Sauvegarder `translations/` à côté de la base SQL avant un retrait. Vérifier le
  [catalogue public](https://api.qurancaption.com/translations) et actualiser les ressources. Voir
  le
  [guide API](https://github.com/zonetecde/qurancaption-style-library-api/blob/main/docs/translations.md).

La bibliothèque compte 78 éditions QuranEnc et 13 éditions Quran Caption, dont un tafsir. Voir
[l’inventaire et les choix par édition](translation-inventory.md).

## Préparer les ressources

Les scripts de `scripts/quran/` s'exécutent depuis la racine du dépôt. `npm run sync:indopak-quran`
et `npm run sync:riwayat-quran` mettent à jour leurs jeux de données. Examiner les changements de
textes, tables et polices avant publication. `sort-reciters.js` trie par nom latin le catalogue
embarqué `static/people/reciters.json`.

`quran-packs.py` lit les JSON et TTF de `resources/<pack>/`. Les WOFF2 de référence des riwayat
restent hors du ZIP. Pour QPC, le script inscrit les tailles et empreintes des 604 pages dans
`pages.json`. Le cache des pages téléchargées reste dans le répertoire de préparation. Le ZIP de
secours QPC V2 ci-dessous suit une procédure distincte.

## Publier une nouvelle version d’un pack

La
[préversion GitHub réservée aux données](https://github.com/zonetecde/QuranCaption/releases/tag/quran-resources)
reste exclue de la dernière release applicative. Conserver le tag, le statut de préversion et les
anciens ZIP. Ne pas y publier de manifeste de mise à jour Tauri.

1. Mettre à jour les sources concernées dans `resources/`. Depuis la racine du dépôt, utiliser un
   répertoire de travail neuf hors du dépôt. Dans cet exemple, remplacer `qpc2` et `2` par le pack
   et un entier supérieur à sa version publiée. Le script utilise la bibliothèque standard de Python
   3.10 ou plus récent.
2. Préparer l’archive et vérifier son empreinte et le diff du manifeste. Seule l’entrée du pack visé
   doit changer. Pour QPC V2 uniquement, extraire aussi les polices originales du dépôt et passer
   leur dossier en dernier argument. Pour les autres packs, omettre cette extraction, le dernier
   argument et les commandes concernant le second ZIP.

```powershell
$stage = Join-Path $env:TEMP ('qc-pack-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $stage
gh release download quran-resources -p catalog.json -D $stage
Copy-Item "$stage/catalog.json" "$stage/before.json"
git archive --format=zip -o "$stage/original.zip" d29d4f291 static/QPC2/fonts
Expand-Archive -LiteralPath "$stage/original.zip" -DestinationPath $stage
python scripts/quran/quran-packs.py $stage qpc2 2 "$stage/static/QPC2/fonts"
Get-FileHash "$stage/qpc2-fonts-2.zip" -Algorithm SHA256
Get-FileHash "$stage/qpc2-2.zip" -Algorithm SHA256
git diff --no-index "$stage/before.json" "$stage/catalog.json"
```

3. Téléverser les ZIP versionnés. Vérifier chaque archive téléchargée et s’assurer que le manifeste
   distant n’a pas changé entre-temps. Publier le manifeste en dernier. En cas d’échec avant ce
   remplacement, le catalogue précédent reste utilisable.

```powershell
gh release upload quran-resources "$stage/qpc2-2.zip" "$stage/qpc2-fonts-2.zip"
gh release download quran-resources -p qpc2-fonts-2.zip -O "$stage/check-fonts.zip"
if ((Get-FileHash "$stage/check-fonts.zip").Hash -ne (Get-FileHash "$stage/qpc2-fonts-2.zip").Hash) { throw 'Polices différentes' }
gh release download quran-resources -p qpc2-2.zip -O "$stage/check.zip"
gh release download quran-resources -p catalog.json -O "$stage/current.json"
if ((Get-FileHash "$stage/check.zip").Hash -ne (Get-FileHash "$stage/qpc2-2.zip").Hash) { throw 'Archive différente' }
if ((Get-FileHash "$stage/current.json").Hash -ne (Get-FileHash "$stage/before.json").Hash) { throw 'Catalogue modifié' }
gh release upload quran-resources "$stage/catalog.json" --clobber
```

4. Contrôler la synchronisation depuis les paramètres. Pour revenir en arrière, republier la
   sauvegarde du manifeste après vérification des autres entrées.

Pour QPC, le script remplit un cache de préparation de 604 pages depuis le CDN de Quran Foundation.
Reprendre le même dossier en cas d’interruption. Le ZIP contient les empreintes des pages et, pour
V1/V2, les tables de glyphes. Pour V1 et V4, fournir dans le dossier de préparation
`qpc1-alternate.json` ou `qpc4-alternate.json`, un tableau de 604 paires `[taille, sha256]` de la
seconde variante validée. Les deux variantes restent hébergées par Quran Foundation. Le client
essaie WOFF2 puis TTF pour V1, TTF puis WOFF2 pour V4.

Pour QPC V2, `qpc2-2.zip` contient aussi les positions des pages dans l’archive historique
`qpc2-fonts-2.zip`. Le client demande uniquement les pages manquantes par plages HTTP sur GitHub
puis sur le miroir. Il vérifie chaque page avant de la conserver. En cas d’échec, il essaie les
pages du CDN puis l’archive complète vérifiée. Les anciens clients conservent leur parcours CDN puis
archive complète. Conserver les anciennes archives pour les catalogues en cache.

Le contrôle hebdomadaire ou manuel `scripts/quran/check-fonts.py` signale les différences sans rien
publier. Vérifier les glyphes, les tables et `fallback.alternatives` avant d’approuver une
modification du CDN et de publier une nouvelle version du pack. Maintenir un compte développeur
actif et le crédit dans l’application conformément aux
[conditions de Quran Foundation](https://api-docs.quran.com/docs/tutorials/fonts/font-rendering/#font-caching-and-app-bundling).

## Démarrage et publication

Un profil vierge doit joindre au moins un fournisseur lors de la première configuration. En cas
d’échec, reconnecter l’appareil et réessayer depuis l’accueil. Si seul QPC V2 reste indisponible,
Hafs peut être utilisé. Windows exige un couple FFmpeg et FFprobe validé par le gestionnaire
d’outils. macOS et Linux contrôlent les exécutables du paquet ou ceux disponibles localement.
Android conserve sa pile multimédia native. Les outils de téléchargement vidéo restent facultatifs
sur ordinateur et ne sont pas proposés sur Android.

Pour produire les installateurs de bureau, choisir **Actions → Build & Release → Run workflow**,
sélectionner la branche voulue, renseigner `QC-<version de src-tauri/tauri.conf.json>` et laisser
`draft` coché. Le contrôle de version et `npm run verify` précèdent les quatre compilations.
Vérifier les installateurs, les signatures de mise à jour et `latest.json` dans le brouillon avant
publication. Aucun push de code ou de données ne déclenche ces compilations.

## Tester un profil Windows isolé

Depuis la racine, lancer `.\scripts\distribution\dev-vierge.ps1` pour retrouver le même profil de
test, ou ajouter `-Nouveau` pour obtenir un identifiant Tauri inédit. `-Verifier` contrôle les
chemins sans lancer l’application. Le script masque FFmpeg, FFprobe, yt-dlp et Deno dans le PATH du
processus et utilise le port 5194. Les données de chaque profil restent sous son identifiant dans
les dossiers Local et Roaming d’AppData. Le script ne supprime aucun profil.

## Vérifications

Le binaire Windows sur profil isolé a installé uniquement QPC V2 au premier démarrage. Contrôles
effectués sur QPC V1 et V2, Warsh, le mot à mot, des éditions des deux fournisseurs et leurs notes.
Un échec HTTP 404 a laissé l’édition installée intacte. Une page corrompue a été restaurée sans
réécrire sa voisine. Deux demandes simultanées d’Hamidullah ont donné le même document. Après
fermeture et réouverture, les 1 218 fichiers de données et de catalogues contrôlés étaient
inchangés, hors reçus d’activation.

La prévisualisation avec déplacement temporel et un export H.264/AAC de 48 images ont utilisé un
glyphe QPC V2. Sur un profil isolé, le blocage du CDN a déclenché le secours GitHub. Avec les accès
externes de la WebView et du client Rust bloqués par proxy, les trois actualisations ont échoué. La
réouverture, l’édition de sous-titres français et l’export 1080p ont fonctionné. Dans le projet de
test, les deux traductions placées aux mêmes coordonnées se superposent.

Sur Xiaomi, l’APK de test a installé les 604 pages QPC V2 et les éditions Hamidullah et Rachid Maach
dans le stockage privé. La prévisualisation native avec QPC V2 et un déplacement dans la vidéo a
fonctionné. L’accès à GitHub et à l’API Quran Caption a exigé un réseau disposant d’IPv4 sur cet
appareil. Aucun export Android ni essai natif macOS pendant cette vérification.
