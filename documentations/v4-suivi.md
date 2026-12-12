# Reconstruction V4

La suite du travail sur les deux natures de projets figure dans [l’inventaire des discours](minbar-v4.md).

Branche de travail `qc/v4-architecture`. Base locale et distante `qc/v4` après actualisation
du 12 décembre 2026 à `29c6154151614667cd864a844f47e50f6c96abdd`. Jalon de référence avant
refonte `6905ad89`. [Comparaison](https://github.com/zonetecde/QuranCaption/compare/qc/v4...qc/v4-architecture)
et [architecture avec diagrammes](architecture-v4.md).

## Étape 11 sur la base de départ

- Bureau `fac8dcd54efb5b5c742eaff77f6d1d4b35b885d3`, mobile `84a05b3ff3ab583460caa5656e5e1c1a192c1e1d`.
  Écarts sur 295 et 1 034 fichiers, données incluses. Minbar étudié en lecture seule à
  `a4b03a89d8baf7a7329c95b12b5f539d208cbde3`. Voir [différences métier](providers.md).
- Sur copie isolée de la base, 840 tests serveur dans 89 fichiers et 420 tests Chromium
  dans 44 fichiers. Couverture des écrans secondaires, sauvegardes, copie Hamidullah,
  archives, sélection Android simulée, médias, lots et annulation. Les cinq onglets restent
  communs. URI et partage Android, FFmpegKit et relais iframe sont des différences voulues
  avec la fenêtre d'export, yt-dlp et les moteurs locaux du bureau.
- Des problèmes de chemins de médias, d'envoi distant après une demande locale, d'export
  différé et de fermeture sans sauvegarde ont été traités. Leur origine dans l'unification
  n'est pas établie. Les régressions de rendu arabe, d'annulation et d'export d'images
  constatées pendant la reconstruction ont été corrigées et retestées.
- Qualification native initiale incomplète. Les [essais antérieurs](video-export.md) incluent
  `fa458af0` sur Xiaomi en debug pendant cinq secondes et `39b22205` sur macOS. Les
  références release Al-Jumu'ah à 1080 × 1920 et 30 i/s restent 29,51 s sur RTX 3060
  et 74,5 s sur Xiaomi 12 avant unification. Les essais courts de cette branche sont détaillés plus bas.

## Périmètre et décisions

Inventaire initial de 492 sources TS, JS et Svelte, 158 sources Rust, Kotlin, Python
et WGSL et 148 fichiers de tests. Graphe analysé sur tout `src`, lecture ciblée des
implémentations, tests, catalogues JSON et interfaces natives par domaine. La revue
manuelle n'a pas couvert chaque ligne des 158 sources natives.

| Étape | Jalons |
| --- | --- |
| Sessions, changements ciblés et restauration des gestes | `9012ce87`, `cc109b72`, `100c52c9` |
| Documents V4, pistes, sauvegarde et protection à la fermeture | `62a3f1c5`, `4dccd452`, `5c51df47`, `c4473460`, `eed4eac2` |
| Fournisseurs, mode local et découpage commun avec annulation partielle | `62ed3c97`, `db0a65c2` |
| Scène partagée et copie d'export figée | `3b362667`, `8ea86d40` |
| Regroupements par fonctionnalité et contrôles de dépendances | `b8151226` |

Les anciens projets et les données de test personnelles n'ont pas servi de cible
d'écriture. La référence du tutoriel précédent reste disponible avec
`git show 29c61541:static/tutorial/1774428451900961.json`. Les utilitaires historiques
de compatibilité et le dialogue V2 sont conservés. Aucun migrateur V3 vers V4 ajouté.

## Vérifications du code à `8ea86d407f0ef975619be7072f15ee0ea6761424`

- `tsc --noEmit` et `npm run check` réussis, zéro erreur ou avertissement Svelte.
  ESLint ciblé sur le cœur, le codec, les commandes revues et les tests associés.
  `rustfmt --check` sur les trois commandes Rust touchées par les chemins de stockage.
- `npm test` donne 890 tests réussis dans 93 fichiers. Le banc de performances, désactivé
  par défaut, a été exécuté séparément. [Protocole, mesures et coût initial](history.md).
- `npm run test:browser -- --run` donne 425 tests Chromium réussis dans 45 fichiers.
  `V4Flow.svelte.spec.ts` monte l'éditeur réel, crée aussi un projet vide isolé, parcourt
  les cinq onglets sur le tutoriel, coupe un verset, utilise Ctrl+Z/Y, sauvegarde, rouvre
  et vérifie le SRT arabe et anglais. Destination, WebView, disque, aperçu et téléchargement
  simulés. Les tests de scène distincts contrôlent l'arabe, les traductions, le WBW et les
  données média envoyées au moteur.
- Les tests du cœur exercent deux sessions indépendantes, une seconde nature fictive,
  une citation, plusieurs pistes et un fournisseur de traduction simulé. Le stockage réactif
  conserve aussi des pistes supplémentaires et empêche un rendu incomplet.
- Revue croisée du stockage, de l'historique et du rendu. Détection des écritures périmées
  dans une même WebView. Un appel natif en cours peut continuer après son annulation.

## Suite de la reconstruction du 12 décembre 2026

[Écart depuis le bilan `f14f9e7a`](https://github.com/zonetecde/QuranCaption/compare/f14f9e7a...qc/v4-architecture).
Dernière révision de code vérifiée `97b161c076210ee797ab485e8b356c28defa8ceb`.

- `f3a979e5` partage le stockage et les sélecteurs entre les natures de projets. Le test
  `test-talk` réutilise la coupe, les pistes liées, les médias, un fournisseur simulé et
  la file de publication. Les lectures, suppressions et écritures sont ordonnées pour
  toutes les instances utilisant le même adaptateur. Une ancienne copie ne peut écraser
  une version plus récente ou ressusciter une suppression.
- `0a87b390` et `b84dea40` séparent les imports de types, les modules nécessaires dès
  l'ouverture et les outils chargés à la demande. Sur 511 sources, la composante cyclique
  de 93 modules à l'exécution a disparu. Le contrôle refuse sa réintroduction. Seul
  `Style.svelte` se référence lui-même. Avec les types et chargements différés, le graphe
  garde des composantes de 117, 2 et 1 modules. Aucun cycle dans le cœur.
- `718c3fb0` retire les transactions ouvertes pendant une attente. Le cas reproduit
  dans `History` annulait une saisie indépendante après un rejet. Les tests vérifient sa
  conservation, Undo/Redo, les résultats concurrents, les écritures hors commande,
  les gestes, la fermeture et la perte d'une cible. Le premier essai Windows a aussi
  révélé une référence de piste échappant au journal avant le montage de l'éditeur.
  Les pistes sont désormais observées à l'hydratation. Les coupes, le réalignement,
  la normalisation audio et l'ajout groupé de médias ont été revus.
- `97b161c0` rattache les commandes de traduction au projet fourni. Un lot mêlant deux
  copies ou visant un texte corrigé est rejeté. Le contrôle interdit les lectures directes
  de l'état global et de l'historique actif dans ces services IA.
- L'état actif reste pertinent pour les raccourcis, la navigation et les interactions
  de l'éditeur. 216 fichiers mentionnent `globalState`, contre 226 au bilan précédent.
  Sur les 9 occurrences restantes de `getFirstTrack(`, 7 appartiennent au lecteur V2,
  une définit la méthode et une choisit la piste personnalisée principale de l'interface.
  Les détails et les [contrats à étendre](architecture-v4.md#frontière-de-la-prochaine-intégration)
  distinguent cette convention de la sélection d'une source de rendu.

## Contrôles regroupés

- Passage complet de 934 tests serveur dans 95 fichiers avec le banc activé au jalon
  `b84dea40`. Passage complet de 427 tests Chromium dans 45 fichiers pendant le chantier.
  Des sélections ciblées ont ensuite couvert les changements. Sur le dernier code,
  79 tests serveur et 33 tests Chromium réussis dans 12 fichiers, dont `V4Flow`,
  les cinq outils IA en mode manuel et les lots. Ces totaux se recouvrent.
- Dernier code vérifié par TypeScript sans émission, ESLint ciblé, contrôle des
  dépendances et Svelte sans erreur ni avertissement. Aucun appel de fournisseur IA réel.
- [Essais natifs isolés](video-export.md#essais-isolés-de-la-branche-darchitecture) en
  release sur Windows et Xiaomi 12. Sauvegarde, remplacement, réouverture, copie des
  médias, aperçu et export synthétique de cinq secondes réussis. Les changements
  ultérieurs du contrôle de suppression, des filtres, des traitements IA et du sélecteur
  de médias ont été vérifiés par les tests automatisés. Les binaires ne représentent
  pas le dernier SHA complet.

## Limites et prochaine action

Une préparation peut devenir caduque après une autre écriture du même document, même
sans conflit de champ. Les appels natifs déjà partis peuvent finir. Les fichiers d'une
autre WebView ou d'un autre processus ne partagent pas le verrou local. Les écrans
et la composition des sous-titres du produit restent spécialisés dans la récitation.
Les pistes supplémentaires sont conservées et les rendus ambigus sont refusés.

Pour compléter la qualification sur appareil, rejouer le parcours depuis l'accueil avec
une copie de référence autorisée d'Al-Jumu'ah à paramètres identiques. Inclure l'import
SAF, la duplication, le partage MediaStore, les lots et l'annulation. Examiner le bord
gauche des glyphes QPC2 avec le préréglage portrait, puis avec la mise en page paysage
conservée lors d'un changement d'orientation. Le workflow `.github/workflows/macos-v4.yml`
exige `refs/heads/qc/v4`. Il reste à qualifier macOS à la révision de travail dans un
environnement autorisé.
