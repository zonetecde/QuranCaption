# Fournisseurs et tâches différées

Le contrat `services/providers/request.ts` est une fonction TypeScript qui reçoit des données et un
contexte. Il vérifie l’annulation avant et après l’appel. Un fournisseur peut relayer le signal au
transport et signaler sa progression en pourcentage. Une commande Tauri déjà lancée peut encore
terminer côté natif. L’annulation empêche alors l’utilisation de sa réponse, sans garantie d’arrêt
du calcul distant.

`projectTask(project, headless)` capture la session et un point de contrôle de l’historique. Une
écriture, un geste en cours, une annulation ou la fermeture de la session peuvent rendre ce point
caduc. Une tâche interactive observe le signal de son ouverture, invalidé même après retour au même
projet. Les tâches hors écran et les lots explicites suivent uniquement la révision de leur propre
projet. Les opérations interactives de segmentation préparent les clips et les textes hors de la
piste active, puis remplacent ensemble les clips, le contexte WBW et les textes téléchargés. Une
réponse vide ou devenue périmée ne vide plus l’ancienne piste. Les traitements IA appliquent les
lots validés progressivement. Les lots déjà acceptés restent annulables indépendamment.

```mermaid
sequenceDiagram
    participant E as Éditeur ou lot
    participant S as runAutoSegmentationForProject
    participant F as Fournisseur sélectionné
    participant H as Historique de la session
    E->>S: Projet, mode, options
    S->>H: Capturer le point de contrôle
    S->>S: Vérifier disponibilité et isoler la sélection audio
    S->>F: request(input, options)
    F-->>S: Réponse, erreur ou annulation
    S->>S: Préparer les clips et vérifier la session
    alt Réponse encore valide
        S->>H: track avec clips, contexte WBW et traduction
        S-->>E: Résumé
    else Annulation ou erreur
        S-->>E: Conserver la piste
    end
```

- `services/segmentation/providers.ts` concentre les commandes locales et distantes. Une demande
  locale reste sur l’appareil. Les corrections Cloud utilisent la session du mix initial. Un JSON
  importé ne déclenche aucun envoi audio.
- `services/providers/translations.ts` normalise les réponses par sourate. `ProjectTranslation`
  garde les textes nécessaires au document et un cache de chapitres par projet, fournisseur et
  édition. Seul le catalogue public des éditions est commun. `TranslationFetchService` prépare les
  correspondances par plage de mots avant de les appliquer en une transaction. Les compteurs lisent
  les pistes liées de `core/tracks.ts`.
- `services/providers/ai.ts` associe les cinq traitements de lots aux commandes natives. Les
  validateurs par tâche restent responsables des propositions. Les modales vérifient la session
  avant écriture. Les tests injectent des fonctions locales et simulent les IPC.

Les services IA reçoivent explicitement le projet qui a fourni les candidats.
`editor/translations/translationEdits.ts` vérifie l’appartenance des clips par identité avant
d’appliquer un lot de mise en gras, de revue, de correspondances WBW ou de découpage d’une
traduction. Les services vérifient les textes utilisés pour les propositions. Une cible périmée
provoque l’abandon du lot et la restauration des changements effectués dans cette commande. La
progression d’une édition modifiée est recalculée sur le projet destinataire.

La normalisation des horodatages audio reçoit le projet d’origine. Les appels portant sur la même
instance de média partagent leur promesse. Les réponses concernant un chemin, une instance ou un
rechargement dépassés sont écartées. La mise à jour des métadonnées sur disque est exclue de
l’historique. Le statut global indique seulement qu’un traitement est en cours. Chaque segmentation
attend sa propre promesse.

## Frontière avec Minbar

Lecture de `origin/legacy-minbar-caption` à `a4b03a89d8baf7a7329c95b12b5f539d208cbde3`. Les fichiers
étudiés incluent `classes/clips/SubtitleClip.svelte.ts`, `types/transcription.ts`,
`TranscriptMarkup.ts`, `StructuredTranslationService.ts`, les sélecteurs du compositeur,
`VideoStyle.svelte.ts` et les fonctions de fusion visuelle.

Le segment Minbar porte du texte libre, des timings relatifs avec confiance et durée parlée, et un
éventuel groupe de fusion visuelle. Une référence dans le texte peut couvrir tout un verset ou une
plage de mots inclusive. Les citations peuvent devenir du texte libre. Les traductions conservent
l’ordre des ancres et les zones intermédiaires. Le sélecteur de passage et l’éditeur de
transcription agissent sur ces ancres. Les modes de fusion arabe, traduction ou les deux et les
styles de locuteur concernent la présentation.

Le fournisseur `services/providers/speech.ts` relie les assistants du discours aux commandes Rust.
Le type de projet détermine les commandes d'édition autorisées. Les traitements de parole préparent
leurs résultats avant une mutation synchrone dans la session d'origine. Voir
[assistants de discours](speech/minbar-ai.md) pour les modèles, les réglages, les appels manuels et
l'annulation, et [l'inventaire V4](speech/minbar-v4.md) pour les parcours couverts.

## Segmentation de récitation V4

### Chemin audio et application

`recitationPlan` filtre la projection native des pistes audibles, toutes par défaut ou une par
identifiant. Les clips restent sur l’horloge du projet. Le mélangeur d’export traite décalages,
trims, gains, fondus et chevauchements. Les deux moteurs reçoivent le même contenu mono à 16 kHz.
QUD reçoit une copie Opus 64 kbit/s transmise par blocs de 256 Kio. Les fichiers PCM, WAV et Opus
sont temporaires. Prévoir de la place pour le PCM stéréo 48 kHz en flottants. Les récitations avec
repères intégrés, les préchargements et le JSON gardent leurs propres entrées.

Le brouillon est calculé avant écriture. L’application utilise une transaction d’historique. Le
recalage travaille sur une copie de la piste, suit les occurrences dans l’ordre et garde les coupes
coraniques et les traductions. Les formules prédéfinies sont réconciliées avec celles détectées et
leur nombre peut changer. Le remplacement reconstruit les clips. Les lots utilisent les mêmes règles
sans confirmation interactive.

### Cloud

Le [contrat v1](https://qud-technologies-quranic-universal-aligner.hf.space/api/v1/openapi.json)
expose 16 routes. Les catalogues et chapitres avec audio ou segments servent au préchargement. Le
montage local passe par `/align/audio/stream` avec progression SSE. Les routes URL, les variantes
synchrones, le contrôle de santé et les deux routes de réalignement complet de session ne sont pas
nécessaires à cette opération. Le compte Hugging Face est facultatif. Les quotas GPU varient selon
le compte et le service. Conserver les avertissements et le périphérique effectif. Les lots
partagent leurs paramètres via `/batches` puis traitent chaque élément en flux.

Le serveur gère pauses, reconnaissance, marges et découpage optionnel. Le résultat de
`/sessions/{audio_id}/split` peut omettre les mots. Les récupérer via la route de session
`timestamps`, en associant les réponses par numéro d’occurrence. Le calcul à la correction transmet
uniquement références, textes et bornes pour une session Cloud dont l’empreinte du plan audio
correspond toujours. L’empreinte ne lit pas le contenu du fichier source. En cas de session expirée,
garder le signalement. Aucun repli vers `/timestamps` avec audio.

### Local

La segmentation locale Hafs propose QuranReciteToText par défaut et Tilawa v6. Dans **IA et
transcription → IA locale**, le minutage des mots et Madd Stretch ont chacun leur préférence. Tilawa
télécharge les deux poids et la référence depuis tilawa.dev selon le manifeste
[tilawa.json](../src/lib/services/segmentation/tilawa.json). Le worker utilise ONNX Runtime Web
embarqué sur un seul thread, les positions confirmées et un alignement CTC par trames de 40 ms. Les
intervalles des voyelles longues sont estimés à partir des phonèmes. Les fichiers restent distincts
de QRTT dans le répertoire privé de l’application.

Les deux versions de QRTT partagent les six mêmes fichiers de données. Le moteur classique
(4bd4ac33) reste actif sur les installations existantes. Le nouveau moteur (6e1d2186) est choisi à
la première installation. La mise à jour est facultative et définitive. Le fichier `qrtt/letters`
est créé après validation. En cas d’échec, la version classique reste utilisable. Les projets déjà
alignés restent inchangés tant que l’utilisateur ne relance pas le calcul.

[letters.patch](../scripts/qrtt/letters.patch) limite la sortie au JSON de sous-titres. Pour Madd
Stretch, les intervalles des lettres sont en secondes absolues et les indices en points de code du
texte uthmani. Sans correspondance unique, le calcul conserve la méthode phonétique. La segmentation
ordinaire désactive le calcul des lettres. Le recalage ciblé utilise toujours le moteur classique.

Les révisions Rust sont fixées dans [le workflow QRTT](../.github/workflows/qrtt.yml). Le correctif
[offline.patch](../scripts/qrtt/offline.patch) retire le serveur HTTP inutilisé, adapte la liaison
MSVC, limite le JSON de l’ABI C et permet l’arrêt entre deux appels d’inférence. Aucun environnement
Rust ou Python n’est requis chez l’utilisateur.

Le correctif [word-alignment.patch](../scripts/qrtt/word-alignment.patch) ajoute un alignement CTC
contraint aux références fournies par le sous-titre. Le mixeur rend uniquement sa fenêtre temporelle
avec les pistes audibles, les décalages et les fondus de l’éditeur. Le moteur réutilise Zipformer,
le vocabulaire et les références Hafs, puis raffine les frontières avec le même traitement
acoustique que la segmentation complète. Il rejette une séquence incomplète ou insuffisamment
reconnue. L’éditeur envoie ses bornes et les références des mots. Les temps reçus sont relatifs au
début de la fenêtre. Aucun audio ne quitte l’appareil.

Sur ordinateur, le travailleur conserve la session ONNX entre deux appels et se ferme après 90 s
d’inactivité. Android conserve une session dans le module de récitation pendant 60 s. Une seule
demande est traitée à la fois et l’annulation interrompt le travail natif. L’alignement ciblé
requiert une mise à jour des binaires QRTT. Les modèles et références vérifiés déjà présents sont
réutilisés.

Le manifeste embarqué [qrtt.json](../src-tauri/src/segmentation/qrtt.json) fixe les noms, tailles et
SHA-256 des fichiers de
[quran-resources](https://github.com/zonetecde/QuranCaption/releases/tag/quran-resources). Au
démarrage, l’application contrôle la taille et le SHA-256 de chaque fichier dans le répertoire privé
stable `qrtt/runtime`. Seuls les fichiers manquants ou dont le contenu diffère sont transférés. La
reprise HTTP Range utilise un fichier partiel propre à la ressource et à son empreinte. Une réponse
incohérente entraîne une nouvelle requête complète pour cette seule ressource. Le fichier actif est
remplacé par renommage après validation. Les fichiers obsolètes et les partiels inutilisés sont
supprimés après validation de l’ensemble. Avant chaque analyse, le moteur vérifie à nouveau les
fichiers locaux sans accéder au réseau. Les modèles et références sont communs. Windows x64 et macOS
Intel ou Apple Silicon ajoutent le programme et ONNX Runtime de leur architecture. Le lanceur
précise le chemin de la bibliothèque. Sous macOS le programme reçoit le mode 0700. La signature ad
hoc du workflow ne vaut pas signature Developer ID ni notarisation. Le workflow teste le lanceur de
production hors interface Tauri.

#### Android

Les bundles construits avec `npm run android:build -- --aab --target aarch64 x86_64` incluent la
fonctionnalité à la demande [recitation](../src-tauri/gen/android/recitation/build.gradle.kts).
Gradle vérifie l’archive de compilation publiée sur GitHub puis intègre QRTT, ONNX Runtime et JNA au
module. Le runtime C++ de FFmpegKit reste dans la base. Seul Play livre les bibliothèques au
téléphone en production. L’application télécharge uniquement les données et les licences. Le NDK lie
les bibliothèques QRTT et Tauri avec un alignement minimal de 16 Kio.

Pour une installation de développement locale sans Play, définir `ORG_GRADLE_PROJECT_qrttDev=true`
dans l’environnement de la commande et compiler avec
`npm run android:build -- --debug --apk --target aarch64`. Installer cet APK avec ADB après avoir
vérifié l’identifiant `com.qurancaption`. Cette variante inclut le code natif dans l’APK de
débogage. Un APK ordinaire sans module annonce son indisponibilité. Pour essayer une compilation
locale, définir `ORG_GRADLE_PROJECT_qrttJniDir` vers le dossier absolu contenant les deux
sous-dossiers ARM64 et x86_64 de l’artefact Android.

#### Mise à jour du moteur

1. Modifier la révision Git, vérifier le correctif, les dépendances et les licences. Lancer le
   workflow sur la branche dédiée ou manuellement une fois disponible sur la branche par défaut.
2. Télécharger les artefacts avec `gh run download RUN_ID -D dist`. Comparer les références et les
   bornes par occurrence dans les résultats. Le test récupère aussi la version publiée et exécute
   une inférence après vérification des empreintes et des signatures macOS.
3. Réunir les six données et les licences actualisées dans un répertoire de travail. Utiliser
   `node scripts/qrtt/stage.mjs dist donnees sortie` depuis la racine pour créer les fichiers nommés
   par empreinte et le manifeste. Ajouter `--letters-only` pour conserver les entrées classiques et
   les données communes si elles sont inchangées. Pour Gradle, archiver `libqrtt_vad.so` et
   `libqrtt_letters.so` dans chaque dossier arm64-v8a et x86_64 avec les licences, puis mettre à
   jour qrttHash dans le projet Android.
4. Ajouter uniquement les nouveaux fichiers à la release quran-resources, sans écrasement. Vérifier
   chaque digest distant avant de distribuer le nouveau manifeste. Les exécutables Android de
   l’archive sont réservés au build. Aucun projet ne peut fournir son URL de code.

Le statut natif est commun à l’éditeur et aux lots. La présence du module Android est contrôlée
avant le téléchargement des modèles. Seuls une ressource manquante, un problème de stockage ou un
incident temporaire proposent une reprise.

### Annulation

Chaque appel annulable réserve un identifiant avant l’envoi à Tauri. La fermeture de la fenêtre ou
le signal de l’éditeur interrompt les étapes réseau, y compris les flux SSE. Le mixeur contrôle
l’arrêt entre les blocs PCM. Les conversions et les processus de bureau sont arrêtés avant la
libération des fichiers temporaires. La préparation partagée des modèles au démarrage reste
indépendante. Couper la connexion ne garantit pas que QUD interrompe un calcul déjà reçu. Sur
Android, l’annulation retire le WAV temporaire propre à l’opération. Le moteur s’arrête aux points
de contrôle de la détection vocale et de la transcription. Un appel ONNX déjà commencé peut se
terminer.

### Qualité et vérification

- Conserver les décisions de matching et de tajwid du moteur. Ignorer la confiance locale
  synthétique lorsque les mots n’ont pas de score et les valeurs locales de 1, ambiguës. Examiner
  scores faibles, alertes de jonction, mots manquants, répétitions et couverture entre segments.
- Convertir les lectures Cloud vers les coordonnées du projet avant de contrôler les références.
  Séparer les versets et les reprises. Préférer les bornes des mots. Signaler les limites
  approximatives, les repères absents, non finis, hors durée, désordonnés ou incomplets.
- Distinguer une erreur de segment sans texte exploitable des clips à revoir. Les rejets sont
  affichés au bilan. Les indications de vérification des clips persistent dans le projet. Un passage
  compte une seule fois dans le total en attente, même si plusieurs catégories le signalent. La
  validation porte sur le motif sélectionné. Corriger les repères laisse les alertes de texte
  intactes. Lecture, sélection et passage au suivant ne valident rien. Le sélecteur de verset et de
  mots sert à corriger le texte. Les timings manuels restent protégés du recalage automatique.

### Mesures de développement du 17 décembre 2026

Comparer
[le port Rust](https://github.com/hussein12347/qrtt-rust/tree/4bd4ac3376b21d75f2c62ab97b0fabd731f5faf8)
et
[le code Python](https://github.com/Iam-Muslim/QuranReciteToText/tree/fe39062f28a11bfee90914844206ae7d7bad84ec)
sur un WAV de 79,81 s, avec 1,2 s de silence initial,
[Al-Fatiha](https://server8.mp3quran.net/afs/001.mp3) puis deux passages
d’[Al-Ikhlas](https://server7.mp3quran.net/basit/112.mp3) à vitesse ×1,35. Les 62 occurrences
indexées coïncident hors introductions. Trois frontières divergent de 85, 105 et 115 ms. Cela ne
démontre ni parité générale ni précision absolue. Certaines reprises et introductions restent
ambiguës. QUD a rejeté deux passages. En local, mesure du processus seul, un passage par entrée,
mémoire résidente échantillonnée toutes les 80 ms.

| Entrée                                  | Durée du traitement Rust | Pic observé |
| --------------------------------------- | -----------------------: | ----------: |
| Al-Fatiha                               |                  5,124 s |     204 Mio |
| Al-Ikhlas                               |                  2,156 s |     173 Mio |
| Montage de 79,81 s                      |                  6,299 s |     196 Mio |
| Deux extraits superposés, second à 25 % |                  3,012 s |     198 Mio |

La référence Python à chaud a pris 7,12 s sans repères de lettres. Les options divergent. Ne pas
extrapoler à un débit moyen ni aux appareils mobiles.

### Validation native du 18 décembre 2026

[Compilation et inférences](https://github.com/zonetecde/QuranCaption/actions/runs/50296028567),
[contrôle des ressources publiées](https://github.com/zonetecde/QuranCaption/actions/runs/50297796754)
et [émulateur Android 16 Kio](https://github.com/zonetecde/QuranCaption/actions/runs/50299088728).
Temps observés en secondes sur les fichiers publics, hors préparation de la timeline. Les mesures de
mémoire proviennent de compteurs différents selon le système.

| Environnement               | Al-Fatiha | Al-Ikhlas | [Al-Mulk](https://server8.mp3quran.net/afs/067.mp3), 455 s |
| --------------------------- | --------: | --------: | ---------------------------------------------------------: |
| Windows x64, runner         |      8,20 |      3,74 |                                                      44,53 |
| macOS Intel                 |      8,72 |      3,33 |                                                      52,30 |
| macOS Apple Silicon         |      7,49 |      2,16 |                                                      37,61 |
| Xiaomi 2201123G, ABI native |     11,66 |      4,90 |                                                      70,17 |
| Android x86_64, émulateur   |     16,20 |         — |                                                          — |

Les quatre plateformes physiques ou runners de bureau ont produit les mêmes 398 références de mots,
introductions comprises, avec les mêmes bornes de segments. Écart maximal de 40 ms sur les bornes
relatives des mots. Cette comparaison ne mesure pas l’exactitude absolue du modèle. Le montage
répété de 638,51 s a donné 151 segments sous Windows et sur le Xiaomi, avec un écart maximal de 25
ms sur les segments et de 85 ms sur les repères relatifs des mots.

Sous Windows, médianes de trois passages alternés des exécutables précédent et publié sur le même
poste, avec leurs bibliothèques respectives. Al-Fatiha passe de 5,29 à 5,55 s, Al-Ikhlas de 2,77 à
2,33 s et le montage de 79,81 s de 6,77 à 6,89 s. Les repères des quatre fichiers historiques sont
inchangés. Sur le Xiaomi, le parcours de débogage avec mixage et transfert IPC prend 30,11 s pour ce
montage. La reprise de la vérification et une nouvelle inférence fonctionnent après redémarrage en
mode avion.

### Conditions de diffusion

QUD Technologies - Qur'anic Universal Audio (https://qud.dev). La
[licence QUA](https://github.com/QUD-Technologies/quranic-universal-audio/blob/main/LICENSE)
distingue les médias rendus des données. Voir la définition de Media et la section 8. La
[licence Rust](https://github.com/hussein12347/qrtt-rust/blob/4bd4ac3376b21d75f2c62ab97b0fabd731f5faf8/LICENSE)
impose la gratuité intégrale et interdit les revenus tirés du code, des modèles et des sorties.
Obtenir une autorisation écrite avant toute monétisation locale. Vérifier séparément les droits sur
l’enregistrement, les traductions,
[Zipformer](https://huggingface.co/Quran-Lab/zipformer_p-arabic-v3) et
[Silero VAD](https://github.com/snakers4/silero-vad/blob/master/LICENSE).

#### Distribution locale et licences

Le fichier QRTT-NOTICES.txt accompagne les données. Le modèle
[Zipformer v3](https://huggingface.co/Quran-Lab/zipformer_p-arabic-v3) relève de la
[NPL 1.3](https://sdk.quranlab.ai/licences/NPL-1.3.txt), distincte des conditions du port Rust.
Conserver la licence et ne pas imposer de conditions supplémentaires au modèle. Les sections 16 à 19
limitent les usages des sorties et du traitement automatisé. En dehors de l’évaluation du moteur,
les lots requièrent un accord écrit de Quran Lab. La confirmation dans l’interface ne constitue pas
cette autorisation. Ne pas utiliser les sorties pour entraîner un modèle. Vérifier la licence en
vigueur avant chaque redistribution.
