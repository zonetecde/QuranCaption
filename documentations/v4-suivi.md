# Reconstruction V4

Branche de travail `qc/v4-architecture`. Base locale et distante `qc/v4` après actualisation
du 12 décembre 2026 à `29c6154151614667cd864a844f47e50f6c96abdd`. Jalon de référence avant
refonte `6905ad89`. [Comparaison](https://github.com/zonetecde/QuranCaption/compare/qc/v4...qc/v4-architecture)
et [architecture avec diagrammes](architecture-v4.md).

## Étape 11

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
- Qualification native incomplète. Les [essais antérieurs](video-export.md) incluent
  `fa458af0` sur Xiaomi en debug pendant cinq secondes et `39b22205` sur macOS. Les
  références release Al-Jumu'ah à 1080 × 1920 et 30 i/s restent 29,51 s sur RTX 3060
  et 74,5 s sur Xiaomi 12 avant unification. Aucune mesure comparable sur cette branche.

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

## Limites et prochaine action

Le contrôle analyse 509 sources. Les fichiers mentionnant `globalState` passent de 230 à 226.
Les occurrences de `getFirstTrack(` passent de 59 à 61. La composante cyclique principale
passe de 117 à 119 modules avec les types et chargements différés, et une seconde en contient
deux. Aucun cycle dans `core`. Le codec applicatif, les sélecteurs et une partie des services
restent liés au projet de récitation. Les opérations `trackAsync` supposent l'exclusivité
de leur groupe. L'intégration d'un second éditeur reste à qualifier.

Aucune compilation ou installation sur appareil, aucun MP4 encodé par cette branche,
aucun service IA réel. Le Xiaomi est détecté, ses installations ont été laissées intactes.
Le workflow `.github/workflows/macos-v4.yml` exige `refs/heads/qc/v4`. Un résultat sur
cette référence ne valide pas cette branche.

Prochaine action technique avant Minbar — caractériser les commandes restantes lisant
le projet actif, en priorité les traitements groupés asynchrones et l'accès aux pistes
dans les services. Pour la qualification native, produire des exécutables isolés du SHA
ci-dessus, puis vérifier sur Windows et Xiaomi la réouverture après remplacement atomique,
l'import SAF et sa duplication, le partage, les lots, l'annulation et les flux décodés
d'Al-Jumu'ah à réglages identiques. Qualifier macOS sur ce même SHA dans un environnement
autorisé. Conserver les mesures séparées selon révision, matériel et mode de compilation.
