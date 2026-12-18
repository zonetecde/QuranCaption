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

Lecture de `origin/minbar-caption` à `a4b03a89d8baf7a7329c95b12b5f539d208cbde3`. Les fichiers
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

Sous Windows x64, `resources.rs` prépare en arrière-plan une version identifiée par le SHA-256 du
manifeste. Une installation à la fois, fichiers partiels avec reprise HTTP Range, contrôle de taille
et SHA-256 puis renommage. Un cache valide est réutilisable sans connexion. Une modification du
manifeste ouvre un nouveau répertoire. Toute mise à jour des poids ou du binaire doit faire l’objet
d’une nouvelle vérification des empreintes et des licences. Le processus Rust séparé utilise un
thread ONNX. La lecture locale disponible est Hafs. Aucun paquet local macOS ou Linux.

Pour Android, la propriété Gradle `qrttJniDir` désigne un dossier absolu contenant
`arm64-v8a/libqrtt_vad.so` et `x86_64/libqrtt_vad.so` (ABI QRTT v1). Elle active le module
[Play Feature Delivery](https://developer.android.com/guide/playcore/feature-delivery/on-demand)
`recitation` avec ONNX Runtime et JNA. Sans cette propriété le module reste absent. Seuls modèles et
données sont téléchargés hors Play. Les bibliothèques QRTT amont inspectées ont des segments PT_LOAD
alignés sur 4 Kio et sont refusées. Fournir des bibliothèques
[compatibles 16 Kio](https://developer.android.com/guide/practices/page-sizes), contrôler également
l’alignement ZIP et tester livraison, reprise, chargement, mémoire et mode avion sur appareil avant
publication. Ce parcours n’a pas été exécuté.

Le statut natif est commun à l’éditeur et aux lots. La présence du module Android est contrôlée
avant le téléchargement des modèles. Seuls une ressource manquante, un problème de stockage ou un
incident temporaire proposent une reprise.

### Annulation

Chaque appel annulable réserve un identifiant avant l’envoi à Tauri. La fermeture de la fenêtre ou
le signal de l’éditeur interrompt les étapes réseau, y compris les flux SSE. Le mixeur contrôle
l’arrêt entre les blocs PCM. Les conversions et le processus Windows sont arrêtés avant la
libération des fichiers temporaires. La préparation partagée des modèles au démarrage reste
indépendante. Couper la connexion ne garantit pas que QUD interrompe un calcul déjà reçu. L’ABI
Android actuelle ne permet pas de préempter l’inférence après son entrée dans la bibliothèque.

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
