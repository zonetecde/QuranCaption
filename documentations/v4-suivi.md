# Reconstruction V4

## Référence avant reconstruction

Fetch du 12 décembre 2026. Base et origine qc/v4 identiques à 29c6154151614667cd864a844f47e50f6c96abdd.
Bureau fac8dcd54efb5b5c742eaff77f6d1d4b35b885d3, mobile 84a05b3ff3ab583460caa5656e5e1c1a192c1e1d.
Minbar a4b03a89d8baf7a7329c95b12b5f539d208cbde3 en lecture seule.

### Étape 11

- Diff avec le bureau sur 295 fichiers et avec le mobile sur 1 034 fichiers, données incluses.
  Le socle unifié garde les cinq onglets et la même clé de projet. Adaptations voulues sur
  Android pour les URI temporaires et persistantes, FFmpegKit, le partage et le relais iframe.
  Le bureau garde la fenêtre d'export, yt-dlp et les moteurs locaux.
- 840 tests serveur sur 89 fichiers à la base, dont copie synthétique Hamidullah, sauvegardes de lots,
  archives et sélection Android simulées, opérations média, segmentation, styles, export et historique.
  Voir rendering.md et video-export.md pour la portée exacte des essais antérieurs
  (notamment fa458af0, 5 s debug Xiaomi et 39b22205 sur macOS).
- Pas de mesure release comparable pour la branche. Le workflow macOS impose qc/v4 même en manuel.
  À qualifier sur matériel isolé avec les mêmes médias et paramètres avant de conclure sur le débit.
- Risques identifiés par lecture du code unifié, attribution historique à vérifier :
  l'enrichissement d'un calcul local peut envoyer l'audio au cloud, les paramètres d'export
  sont lus après des attentes et la duplication de médias garde des chemins vers l'original.
  Ne pas attribuer automatiquement ces défauts à l'unification.

## Conception

Un seul graphe de données par session. Les adaptateurs réactifs alimentent les composants.
Les changements locaux sont journalisés sur les champs touchés. Les instantanés sont réservés au
stockage et aux exports. Garder les contrôles du catalogue, les deux coordinateurs et le moteur Rust.
Prochaine action : raccorder session, modèle, stockage et rendu, vérifier une coupe de bout en bout.
