# Recette et mesures comparatives

Les seuils sont des cibles proposées. Aucune durée d’export, compatibilité de pilote ou économie de
RAM n’a été mesurée pendant la conception.

## Corpus reproductible

| Cas        | Préparation et intérêt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Court      | Récitation locale autorisée de 8 s, fond uni, une aya entre 1 et 6 s, MP4 1280×720, 30 fps, audio 48 kHz. Pour le diagnostic temporel utiliser une piste synthétique distincte avec impulsion et flash simultanés à 1, 4 et 7 s.                                                                                                                                                                                                                                                                                                                           |
| Fond       | Clip UHD 3840×2160 à damier et repères de bord, rotation et ancre décentrée, export 1920×1080 ; seconde passe portrait. Distingue crop, bandes et éventuel prétraitement.                                                                                                                                                                                                                                                                                                                                                                                  |
| Boucle     | Fond de 2 s avec compteur incrusté sur récitation de 9 s. Sonder aux images avant/après 2, 4, 6, 8 s et à la fin. Ajouter deux sources en fondu pour tester chevauchement.                                                                                                                                                                                                                                                                                                                                                                                 |
| Texte      | Aya en deux plages de mots, traductions RTL et française éditées, exemple CJK, deux mots horodatés, diacritiques, deux couches qui se croisent. Scinder et déplacer la frontière séparément.                                                                                                                                                                                                                                                                                                                                                               |
| Long       | Générer 1 201 fragments visuellement distincts de 0,25 s plus trois changements WBW par fragment ; ajouter silences et keyframes. Compter les changements effectivement rendus. Refaire en doublant la durée à budget constant.                                                                                                                                                                                                                                                                                                                            |
| Réel privé | Lecture structurale locale des JSON UTF-8 dans le répertoire applicatif com.qurancaption/projects : 268 manifestes lisibles, un avec plus de 1 000 entrées sur la piste Subtitle, maximum 1 414. Les 268 ont une piste audio, vidéo et sous-titres ; les pistes libres portent CustomText dans 194 cas et CustomClip dans 74. Reprendre le manifeste au maximum de clips comme référence privée, distinguer silences et changements visibles. Vérifier les accès médias sur place. Garder hors dépôt noms, chemins, texte, captures et empreintes privées. |

## Exécution

Figer les builds et configurations (voir README), modèle d’appareil, OS, pilote, codec réellement
sélectionné, RAM, température initiale, dimensions, cadence, police et version du corpus. Utiliser
un profil de test séparé, jamais la bibliothèque active. Comparer D publié et main quand une règle
RTL intervient. Pour chaque projet, même montage dans V3 et V4, avec table locale de correspondance
des bornes ; avant l’import V3, reconstruire le jeu synthétique par les commandes normales. Export
sur Windows, macOS, Linux, Android physique ARM64 (au moins un appareil contraint et un autre SoC).
Faire une passe cache vide et trois passes chaudes, médiane et étendue ; alterner ordre V3/V4 après
refroidissement.

| Test                   | Mesure et condition de passage proposée                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1 — premier projet    | Depuis installation propre et sans réseau, importer depuis sélecteur, poser le fragment, lire, annuler/rétablir, fermer et rouvrir, exporter et ouvrir dans un lecteur distinct. ffprobe doit décrire AVC/AAC, 240 images à 30 fps pour 8 s, une durée à une image près. Android : tester URI non seekable, fournisseur lent, refus puis réautorisation et partage.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| V2 — fidélité et temps | À la résolution projet et sans guides, capturer l’aperçu en pause à l’instant PTS de chaque image ciblée ; extraire du MP4 l’image par index de présentation. Comparer géométrie des boîtes (≤1 px), ordre Z, glyphes, mot et numéro exacts, alpha dans le format transparent. Normaliser gamme et espace couleur avant SSIM (cible ≥0,98 sur zone texte ET cadre entier) et inspection côte à côte des diacritiques. Sur les impulsions, corréler PCM décodé et flash : écart ≤1 image, dérive finale ≤1 image, tenir compte du priming AAC. Tester 30000/1001, seek arrière, jonction exacte et dernière image. Documenter les divergences V3 connues, notamment crossfade aperçu.                                                                                                                                                         |
| V3 — débit et mémoire  | Chronométrer commande → fichier public lisible et détailler sonde, capture, prétraitement, conversion, encodeur, publication. Relever taille temporaire max, occupation en octets par file, temps bloqué, fps et durée export/durée montage. Échantillonner à 100 ms le groupe de processus (Windows private bytes/working set, macOS footprint, Linux PSS, Android dumpsys meminfo et traces Perfetto pour pics). Inclure processus auxiliaires, surfaces et mémoire pilote disponible ; comparer chaque plateforme à elle-même. Injecter une latence de 100 ms/image en sortie : files sous budget, producteur en attente, aucun PTS perdu. Doubler Long : plateau des buffers constant, séparer coût des métadonnées. Cible initiale médiane chaude ≤ V3 à qualité égale ; tout dépassement documenté par étape avant décision GPU/proxy. |
| V4 — sémantique        | Couper un parent traduit : deux copies indépendantes à revoir. Modifier le temps seul : texte inchangé. Déplacer les mots : plage recalculée, ancienne correction retrouvable ; undo restaure les deux côtés. Tester répétition d’aya, silence, limites de page QPC, édition RTL, redimensionnement écran et réouverture. Faire valider le sens du fragment et la lecture des marques par un lecteur et un traducteur.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| V5 — interruptions     | Annuler pendant import, décodage, file saturée, drain et publication. Avant le point de publication, viser acquittement <2 s hors E/S système bloquée, zéro job vivant ou résultat partiel présenté comme terminé. À la course finale rendre un résultat unique. Simuler disque plein, perte de permission, fermeture forcée entre écriture et remplacement, suspension Android écran éteint. Restaurer une révision complète, relancer un second export, vérifier nettoyage.                                                                                                                                                                                                                                                                                                                                                                |
| V6 — parité étendue    | Pour chaque ligne de feature-inventory, rejouer son critère sur les plateformes prouvées puis les cibles V4. Consigner ID, build, plateforme, entrée, attendu, observé, statut réussi/écart/bloqué, justification et jalon de reprise. Vérifier services avec et sans compte, langue arabe et clavier, paquet signé sur système propre. Un contrôle affiché sans action réussie reste à vérifier.                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Deux parcours de livraison aux étapes 57–60

Pendant la construction, utiliser le contrôle de fin de la seule étape demandée. Les vérifications
MP4 ci-dessous se font après validation de l’éditeur en aperçu à 54.

**V1** conserve le cas Court de récitation ci-dessus. **V1b** : choisir « Vidéo à sous-titrer »,
importer un MP4 parlé autorisé de 8 s, 1280×720 à 30 fps avec mouvement visible, et saisir une
phrase entre 1 et 6 s. Corriger une faute, sauver, fermer complètement et rouvrir. Rechercher
avant/pendant/après la phrase dans le moniteur utilisé par V1. Exporter le projet rouvert via le
même profil et le même job. Un lecteur externe doit restituer l’image source en mouvement, la voix
et le texte corrigé dans la seule plage prévue. Appliquer les contrôles ffprobe, durée et
synchronisation de V1 aux deux fichiers sur desktop et Android physique. Exécuter V1b hors ligne
avec le fournisseur de corpus indisponible et un compteur d’ouvertures du corpus égal à zéro, y
compris au lancement et à la réouverture.

**V-mixte (édition aux étapes 30–35, comparaison MP4 aux étapes 57–60)** : dans une khutba, corriger
la phrase du premier clip, isoler le passage suivant puis le rattacher à une āya. Vérifier identité
du clip, temps, style, lecture, plage de mots, édition et unités de traduction publiées. Annuler
puis rétablir avant sauvegarde, rouvrir, comparer au même PTS les images du moniteur et du MP4 de
part et d’autre de la coupe. Aux étapes 45–50, rejouer à partir des propositions MB02–MB05 : ignorer
une ligne incertaine, vérifier qu’aucune mutation ne précède l’acceptation, refuser une réponse
devenue périmée. Consigner plateforme et preuve par ID.

## Arbitrer avec les résultats

Choisir logiciel ou matériel après V2/V3 sur deux SoC, avec mêmes dimensions, qualité visuelle et
température. Garder copie privée ou accès persistant Android selon V1/V5 (choix à l’étape 11 : copie
privée). Choisir règles de conversion V3 par type de piste après V2/V4 sur projet privé et jeux
minimaux ; toute perte signalée avant import. Pour les fournisseurs réseau et les presets
communautaires, tester expiration de clé et disponibilité avant activation. Port iOS : test de
faisabilité sur appareil signé (sélecteur, cycle veille/reprise, lecture arabe et MP4), puis
décision de financement ; aucun résultat iOS supposé.

## Essais à programmer après la revue de conception

| Décisions et parité     | Protocole                                                                                                                                                                                       | Observation à consigner                                                                                                                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1/N2/N7, TR01–10, MB01 | Faire rattacher une āya dans la khutba mixte, déplacer une borne temporelle puis transférer un mot. Refaire en UI RTL avec clavier et sur téléphone. Comparer aux deux manifestes de référence. | Le participant prédit quels texte, extrait et timing vont changer. Vérifier les deux clips et le brouillon après réouverture ; noter toute aide nécessaire.                                                                                     |
| N3/N8, MB02–06          | Simuler un lot de trois propositions. Modifier le contenu d’une cible, déplacer la sélection sur une autre, puis annuler le job avec une réponse tardive.                                       | Le groupe périmé est signalé, le groupe indépendant demeure disponible ; aucune application implicite. Appliquer les groupes choisis puis undo restaure texte, styles et mappings.                                                              |
| N4, TL11                | Deux occurrences du même signal avec impulsion ; empiler clarity et echo sur la seconde, inverser, désactiver, réactiver, seek au raccord puis réexporter.                                      | Comparer PCM avant encodage, même fréquence et mêmes canaux, à PTS égaux. Mesurer latence et erreur max (cible : ≤1 unité PCM16 pour la référence CPU). La première occurrence reste identique ; comparer l’acceptabilité de la coupe de queue. |
| N5/N6, ME02/CO07–10     | Retirer une occurrence puis retirer la source. À part, présenter trois moteurs : disponible, modèle absent, cloud sans clé. Choisir le mode hors ligne puis annuler un alignement.              | Vérifier qu’on peut anticiper le nombre de clips touchés et identifier pourquoi un moteur est indisponible. Zéro appel réseau pour la demande locale. Aucun temporaire actif après abandon.                                                     |

## Recette des liens et du transfert éditable

**MT02 (étapes 13 et 18–21).** Déposer deux fois le même MP4, avec un claquement audible et une
image repère. Dans cette fixture les quatre occurrences utilisent le même assetId ; vérifier que le
projet contient deux paires distinctes. Sélectionner la première vidéo, déplacer, rogner, scinder
puis supprimer sa moitié droite. Après chaque geste, contrôler les deux pistes, les offsets, le
repère sonore, l’autre paire et les positions des sous-titres. Annuler/rétablir chaque commande.
Verrouiller un partenaire et tenter une coupe, puis tenter une coupe hors intersection sur une
source dont les flux ont des débuts différents : aucune demi-mutation. Délier depuis le menu,
déplacer et rogner le son seul, supprimer la vidéo, puis annuler jusqu’à retrouver la paire.
Enregistrer et rouvrir une fois lié et une fois délié : mêmes IDs, mêmes relations et même rendu.

**E1 • Projet sans médias (étape 55).** Créer un projet mixte avec deux montages du même MP4, une
paire encore liée, un son indépendant rogné et une pile d’effets réglée. Exporter le projet sans
médias, inspecter package.json et vérifier l’absence de fichiers source. Sur un autre ordinateur
avec un profil vierge, ouvrir sans les originaux. Les clips hors ligne conservent leurs pistes,
inUs/outUs, sourceInUs, streamIndex, liens et effets. Essayer un homonyme de mauvaise empreinte puis
annuler : rien ne bouge. Sélectionner la bonne source une fois. Contrôler toutes ses occurrences, le
raccord audio/vidéo et les réglages, puis modifier et sauvegarder le projet rouvert.

**E2 • Projet avec médias (étape 55).** Exporter la même révision avec médias. Vérifier le manifeste
identique à E1, un fichier embarqué par asset, sa taille et son empreinte. Déplacer uniquement le
paquet sur un autre ordinateur, source d’origine déconnectée. Importer dans un répertoire vierge ;
les chemins résolus pointent vers les copies privées extraites. Lire, rogner un plan, enregistrer,
rouvrir et exporter le MP4. Comparer avant la retouche la même image et le même instant audio que
sur le poste initial. Une copie de paquet dont une entrée média manque doit être refusée avant
publication du projet importé. Sur Android, répéter le choix du fichier et la relocalisation par URI
système.
