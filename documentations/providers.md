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
  locale exige la capacité desktop. Le complément MFA appartient à l’adaptateur cloud. Le
  redimensionnement d’un clip local ne déclenche pas d’envoi. L’import explicite d’un JSON Hugging
  Face et le calcul WBW demandé séparément peuvent toujours appeler le service distant.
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
