# Construire Quran Caption V4 en 60 étapes

Le numéro indique l’ordre de réalisation. Une demande porte sur **une seule étape**. Partir de la
dernière étape vérifiée, réaliser le changement indiqué, exécuter son contrôle et s’arrêter pour
revue. Si un contrôle échoue, rester sur cette étape. Les identifiants de parité précisent le
périmètre produit auquel elle contribue ; le reste d’une famille de fonctionnalités garde ses
propres critères dans le registre.

**Préparation 00, avant les 60 étapes.** Sur la branche V4, retirer l’ancienne application et
conserver seulement `README.md`, `docs/` et `.git` à la racine. Contrôler cet état avant de créer
les fichiers Qt. [Prompt de préparation](first-implementation-task.md)

**Premier résultat applicatif :** une fenêtre Qt Quick vide sur le poste de développement (01).
L’accueil arrive à 03, l’écran principal de l’éditeur à 07, le premier texte libre à 28. Les étapes
01–54 se vérifient par lancement, sauvegarde, lecture et inspection du projet. Les sorties
commencent à 55. Le premier MP4 arrive à 57 sur desktop puis à 58 sur Android. Les scénarios V1/V1b
deviennent alors des recettes de bout en bout.

## Lancement et accueil

| Étape                        | Résultat à réaliser                                                                                                                   | Contrôle de fin                                                                      | Parité / conception |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------- |
| 01 · Initialisation          | Créer le CMakeLists.txt à la racine du dépôt et configurer CMake pour lancer une fenêtre Qt Quick vide sur le poste de développement. | Une compilation propre ouvre la fenêtre puis se ferme normalement.                   | EX12                |
| 02 · Démarrage Android       | Déployer cette même fenêtre avec le kit Android ARM64.                                                                                | Elle s’ouvre sur téléphone et revient au premier plan après suspension.              | EX12 EX13           |
| 03 · Accueil vide            | Afficher la page Projets au lancement, en utilisant les ressources de langue du produit ; proposer l’entrée du parcours guidé.        | Sur les deux dispositions, le titre et l’action Nouveau projet restent accessibles.  | P01 PR08            |
| 04 · Choix du parcours       | Depuis Nouveau projet, choisir Récitation du Coran ou Vidéo à sous-titrer.                                                            | Retour annule le choix ; continuer donne un nom et un parcours au projet en mémoire. | P01 MB01            |
| 05 · Document de projet vide | Écrire puis lire le manifeste minimal du projet créé.                                                                                 | Après redémarrage, UUID, titre, orientation et parcours correspondent à la saisie.   | P01 PR04            |
| 06 · Bibliothèque d’accueil  | Lister les projets enregistrés, ouvrir par ID, trier et filtrer leurs fiches.                                                         | Deux projets homonymes s’ouvrent séparément avec leurs réglages.                     | P02 PR02 PR03       |

## Espace de travail et projet

| Étape                                | Résultat à réaliser                                                                          | Contrôle de fin                                                                                     | Parité / conception |
| ------------------------------------ | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------- |
| 07 · Page principale de l’éditeur    | Relier l’accueil à un espace de montage vide avec chutier, moniteur, timeline et inspecteur. | Ouvrir un projet depuis sa fiche, vérifier son titre puis revenir à l’accueil.                      | P01 MO01            |
| 08 · Navigation tactile de l’éditeur | Adapter la page précédente en mode portrait avec feuille contextuelle.                       | Passer de Médias à Montage, ouvrir la feuille et la fermer par Retour en gardant le projet courant. | EX13                |
| 09 · Commandes et historique         | Faire passer une première mutation réelle, le renommage, par la session et son historique.   | Renommer, annuler, rétablir ; ouvrir un autre projet conserve deux historiques distincts.           | L03 TL05            |
| 10 · Sauvegarde et reprise           | Sauvegarder les révisions validées et récupérer la dernière génération lisible.              | Interrompre l’écriture d’un renommage et rouvrir une génération complète.                           | P01 PR04            |

## Chutier, timeline et lecture

| Étape                           | Résultat à réaliser                                                                                      | Contrôle de fin                                                                 | Parité / conception |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------- |
| 11 · Import dans le chutier     | Choisir un fichier local, le copier en privé et identifier ses flux, avec sélecteur système sur Android. | Un MP4 donne une fiche avec flux son/image ; annuler le sélecteur ne crée rien. | M01 ME01            |
| 12 · Pistes et règle temporelle | Afficher les pistes du document et placer la tête de lecture en microsecondes.                           | Cliquer ou toucher une graduation place le curseur au même temps après zoom.    | L01 TL01            |
| 13 · Occurrences audio et vidéo | Déposer un média sur ses pistes et persister la paire A/V par IDs.                                       | Deux dépôts du même MP4 donnent deux paires indépendantes après réouverture.    | M01 TL02 MT02       |
| 14 · Transport audio            | Lire, mettre en pause et chercher dans l’occurrence audio avec l’horloge de lecture.                     | Repartir à mi-clip fait entendre le passage attendu ; le curseur suit le son.   | M04 MO01            |
| 15 · Image dans le moniteur     | Afficher l’image source correspondant au curseur en pause puis en lecture.                               | Sur un clip avec claquement visible, vérifier l’image au seek avant et arrière. | M04 MO01            |
| 16 · Sélection et inspecteur    | Sélectionner une occurrence ou une paire, étendre la sélection et montrer le membre actif.               | Toucher le son d’une paire sélectionne les deux et ouvre ses paramètres audio.  | L02 MT01            |
| 17 · Navigation de timeline     | Zoomer, afficher l’onde, naviguer entre raccords et poser des repères nommés.                            | Retrouver un repère après zoom et réouverture, au même instant.                 | L02 MT08 TL07       |

## Gestes de montage

| Étape                              | Résultat à réaliser                                                                       | Contrôle de fin                                                                                         | Parité / conception |
| ---------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------- |
| 18 · Déplacements et aimantation   | Déplacer par geste ou d’une image ; aimanter une paire avec un delta commun.              | Le son suit l’image ; après Délier l’audio et la vidéo, il reste en place. Undo restaure le lien.       | L01 MT01 MT02       |
| 19 · Rognage                       | Déplacer un bord avec contrôle de la réserve source et de la durée minimale.              | Rogner à gauche change sourceInUs ; une paire atteint ensemble la première limite disponible.           | TL03 MT02           |
| 20 · Scission et presse-papiers    | Couper au curseur, copier ou dupliquer une occurrence montée.                             | Après scission A/V, les moitiés droites forment une nouvelle paire ; annuler retrouve les IDs initiaux. | TL04 MT03           |
| 21 · Opérations sur les pistes     | Ajouter et organiser les pistes, verrouiller l’édition, masquer l’image ou couper le son. | Un verrou audio bloque le déplacement de toute sa paire ; le mute ne déplace aucun clip.                | MT04 L01            |
| 22 · Prélèvement source            | Lire un asset dans son contexte source, choisir entrée/sortie et poser la plage.          | Prélever de 2 à 5 s produit une occurrence de 3 s au curseur.                                           | MT05                |
| 23 · Insertion et écrasement       | Placer la plage en choisissant d’ouvrir un espace ou de remplacer la zone ciblée.         | Insérer 2 s décale l’aval ; écraser les mêmes 2 s conserve la position du plan suivant.                 | MT06                |
| 24 · Raccords et fermeture de vide | Distinguer roll, ripple et suppression simple sur les pistes annoncées.                   | Déplacer un raccord de trois images conserve la durée en roll et décale l’aval en ripple.               | MT07 L04            |
| 25 · Fond, cadrage et boucle       | Placer une image ou vidéo de fond et régler son cadrage, sa rotation et sa répétition.    | Le moniteur montre le raccord d’une boucle de 2 s sous une récitation de 9 s.                           | M04 S05 MT09        |
| 26 · Mixage et effets audio        | Appliquer au clip sa pile ordonnée, son gain et sa vitesse selon le plan audio commun.    | Écouter deux occurrences du même signal, régler la seconde puis la désactiver et annuler.               | M05 TL11            |
| 27 · Transition entre plans        | Poser une dissolution ou un fondu audio de durée bornée par les poignées source.          | Relire le début, le milieu et la fin au moniteur ; une durée impossible est signalée.                   | MT10 S05            |

## Sous-titres, versets et traductions

| Étape                                  | Résultat à réaliser                                                                    | Contrôle de fin                                                                                       | Parité / conception         |
| -------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------- |
| 28 · Sous-titre libre                  | Saisir une phrase et ses bornes sur la piste de sous-titres, puis la modifier.         | La phrase corrigée se rouvre et s’affiche seulement dans sa plage, corpus indisponible.               | MB01                        |
| 29 · Fragment coranique manuel         | Charger le corpus à la demande et poser un extrait d’aya dans le même moniteur.        | Sélectionner deux mots puis vérifier la référence et les glyphes après réouverture.                   | Q01 CO01                    |
| 30 · Rattachement dans un projet mixte | Remplacer le contenu d’un clip libre par une référence coranique en une commande.      | Dans la khutba, la phrase précédente, les temps et le style restent intacts ; undo restitue le texte. | MB01 Q01                    |
| 31 · Lectures et polices               | Résoudre les correspondances de lecture et les polices paginées avant la composition.  | Changer de page et tester une correspondance non bijective sans perdre la référence de départ.        | Q09 CO12 CO13               |
| 32 · Découpage des fragments           | Distinguer coupe temporelle, transfert de mots et fusion visuelle, avec historique.    | Une fusion garde les temps ; transférer un mot revalide les textes concernés.                         | Q06 Q07 Q08 L04             |
| 33 · Silences et introductions         | Insérer silence, formule ou introduction de récitation au bon instant.                 | Une intro précède la première aya sans modifier sa numérotation.                                      | Q02 CO02 CO03               |
| 34 · Éditions de traduction            | Ajouter une édition, choisir un extrait publié et sa direction propre.                 | Dans la khutba mixte, rouvrir l’extrait RTL et contrôler édition, version et plage.                   | T01 TR01 TR02 TR10          |
| 35 · Édition des traductions           | Corriger un extrait, sélectionner les unités et rapprocher les cues SRT des fragments. | Deux fragments d’une aya gardent leurs corrections distinctes ; vérifier un exemple CJK.              | T02 T04 TR03 TR04 TR05 TR06 |
| 36 · Mot à mot manuel                  | Éditer les temps de mots et les plages correspondantes dans une traduction.            | Le surlignage passe au bon mot au seek et revient après undo.                                         | Q10 TR08                    |

## Habillage et sources

| Étape                          | Résultat à réaliser                                                            | Contrôle de fin                                                                               | Parité / conception |
| ------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ------------------- |
| 37 · Style du texte            | Modifier police, taille et attributs inline selon la portée sélectionnée.      | Mettre un mot en gras conserve la couleur de ses voisins et le style de l’autre édition.      | S01 TR09 ST01 ST02  |
| 38 · Calques et incrustations  | Ajouter texte/image libre, ordre Z et évolution d’un réglage dans le temps.    | Rouvrir deux calques superposés et retrouver leur ordre et la valeur intermédiaire de la clé. | S02 S03 MT09        |
| 39 · Préréglages d’aspect      | Enregistrer et réappliquer une composition de styles à d’autres cibles.        | Un autre projet reçoit le preset malgré des IDs de clips différents.                          | S04 ST08 ST09       |
| 40 · Accès aux médias distants | Brancher les sources du chutier à l’import existant, un fournisseur à la fois. | Tester un téléchargement, un échec et une relance par fournisseur, sans ressource fantôme.    | M02 M03             |

## Assistance et traitements

| Étape                                  | Résultat à réaliser                                                                            | Contrôle de fin                                                                                    | Parité / conception |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------- |
| 41 · Revue des propositions            | Présenter un résultat préparé sur fixture, le comparer à la source et appliquer une sélection. | Modifier une cible pendant la revue invalide seulement son groupe ; annuler restaure les autres.   | MB02 T03            |
| 42 · Segmentation importée             | Importer un alignement JSON dans la revue et appliquer ses plages par occurrence.              | Deux répétitions d’aya restent distinctes et un refus conserve les clips existants.                | Q03 Q05             |
| 43 · Alignement cloud                  | Utiliser la stratégie distante pour proposer des timings puis réaligner une sélection.         | Un refus d’envoi ou une réponse tardive laisse le montage intact.                                  | Q03 Q05             |
| 44 · Alignement local                  | Installer et sonder l’auxiliaire desktop puis exécuter le même contrat hors ligne.             | Modèle absent expliqué ; avec modèle présent, pas de requête réseau. Qualifier Android séparément. | Q04                 |
| 45 · Transcription de parole           | Transcrire l’audio choisi et présenter des phrases temporisées dans la revue.                  | Sur un clip rogné, accepter un lot sans dédoubler les mots à sa frontière.                         | MB02                |
| 46 · Correction de transcription       | Corriger les phrases ; proposer le réarrangement des mêmes mots comme action distincte.        | Refuser une correction, accepter un nouveau découpage puis retrouver les deux états par undo.      | MB03 MB06           |
| 47 · Détection de références           | Proposer une āya ou une citation sur un passage libre.                                         | Choisir la citation seule garde le texte libre ; accepter l’aya vérifie la référence.              | MB04                |
| 48 · Traduction structurée             | Traduire par lots en protégeant les extraits publiés déjà revus.                               | Une proposition sur texte périmé est rejetée et le choix d’édition est conservé.                   | MB05                |
| 49 · Découpage assisté des traductions | Brancher le Trimmer sur la revue par occurrence d’aya.                                         | Des plages incomplètes ou incompatibles avec une plage verrouillée sont signalées.                 | T03 TR07            |
| 50 · Gras et correspondances assistés  | Brancher d’abord le gras, puis le mapping mot à mot, avec un validateur propre à chaque outil. | Le gras ne change aucun mot ; un index de mapping hors limites n’est jamais appliqué.              | T03 Q10             |

## Projets de travail et recette de l’éditeur

| Étape                               | Résultat à réaliser                                                                                | Contrôle de fin                                                                                                    | Parité / conception |
| ----------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------- |
| 51 · Répétition Hifz                | Créer les répétitions d’une sélection de versets en réutilisant les clips audio et textuels.       | Compter les répétitions, écouter les pauses, puis annuler en un geste.                                             | Q11 TL10            |
| 52 · Organisation des lots          | Importer le CSV, sélectionner des projets et enchaîner les traitements d’édition déjà disponibles. | Un lot interrompu reprend sur les projets restants ; le travail accepté reste enregistré.                          | P04 P05             |
| 53 · Import des projets historiques | Convertir sur copie les formats V3 avec rapport sur les sources, polices et propriétés absentes.   | Une source relocalisée restaure toutes ses occurrences et leurs coupes.                                            | P03 ME02            |
| 54 · Recette de l’éditeur           | Suivre les deux parcours guidés puis relire la khutba mixte, en aperçu sur desktop et téléphone.   | Un nouveau projet de chaque type se rouvre au bon contenu ; après une coupe, le son et l’image restent synchrones. | PR08 MB01 MT02      |

## Échanges, exports et qualification

| Étape                              | Résultat à réaliser                                                                                           | Contrôle de fin                                                                                       | Parité / conception |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------- |
| 55 · Échange du projet éditable    | Produire les deux paquets de projet (références ou sources incluses).                                         | Réussir E1/E2 sur un second poste et reprendre le montage après import.                               | P03 MT11            |
| 56 · Sorties texte et images       | Produire les sorties documentaires depuis la plage validée, format par format.                                | Comparer SRT/VTT, JSON, chapitres et PNG aux instants et cibles du moniteur.                          | X04                 |
| 57 · Premier MP4 desktop           | Encoder un snapshot court en AVC/AAC avec le même évaluateur que l’aperçu.                                    | Un lecteur externe restitue les deux cas V1/V1b avec image, texte et audio synchrones.                | X01                 |
| 58 · Premier MP4 Android           | Adapter la publication du même job au sélecteur système et à l’ouverture par URI.                             | Sur appareil physique, ouvrir les deux MP4 hors de l’application et vérifier leur durée.              | X01 X03             |
| 59 · Contrôle des exports          | Gérer progression, arrêt et relance, puis étendre la file aux profils, plages et lots.                        | Annuler un job, relancer le suivant ; une plage garde son origine audio et aucun partiel n’est livré. | X02 X03 P05         |
| 60 · Qualification de la livraison | Exécuter les recettes de parité, fidélité, durée, pression mémoire et interruption sur les builds distribués. | Consigner V1–V6, V1b, E1/E2 sur Windows, macOS, Linux et Android ; signaler tout écart avec son ID.   | X01 X03 EX12        |

## Comment demander la prochaine brique

Exemple pour 03 : « Réalise uniquement l’accueil vide, en repartant du lancement validé à 02. Montre
la page Projets et le bouton Nouveau projet sur desktop et Android. Le choix du parcours sera traité
à 04. Donne le résultat du contrôle de 03 et arrête-toi. » Le même format s’applique aux autres
lignes. Un défaut de lecteur MP4 n’entre pas dans la recette de l’accueil ; à 09, une seule action
annulable suffit pour prouver le fonctionnement de l’historique.

## Portée des étapes et compléments de parité

Pour une étape qui concerne plusieurs fournisseurs, formats ou commandes, la première unité
vérifiable est celle nommée dans le contrôle de fin. Livrer les variantes séparément, en reprenant
le même numéro et en nommant la variante. Par exemple, à 35, corriger un extrait manuellement puis
consacrer une autre intervention à l’import SRT. À 50, faire valider le gras avant de demander le
mapping. À 56, commencer par SRT, relire le fichier puis traiter VTT, JSON, chapitres et PNG chacun
séparément.

Les capacités ci-dessous conservent leurs recettes individuelles dans
[le registre](registre-parite.md), [l’inventaire](feature-inventory.md) et
[la validation](validation.md). Leur rattachement indique quand leur dépendance devient disponible.
Elles peuvent faire l’objet de demandes distinctes ; elles ne sont pas des conditions implicites
pour terminer le premier prompt.

| Après l’étape    | Travaux complémentaires et contrôles à conserver                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 06–10            | PR02–03, PR08, PR12–16, I01–02 : classer, dupliquer, préférences, raccourcis, tutoriel et services. Valider chaque parcours séparément, y compris connexion expirée, signets et confidentialité des notes. Le contexte de verset requis par PR15 devient disponible à 29. |
| 17–39            | TL06–11, CO01–13, TR01–10, ST01–09 : reprendre les variantes du registre au rythme des outils correspondants (décalage, recadrage par ayat, surcharges, keyframes, presets communautaires). Vérifier au moniteur avant les comparaisons MP4 de 57–60.                     |
| 40–52            | ME03–06, MB02–06, P04–05 : tester chaque fournisseur et automatiser en lot uniquement les opérations individuelles déjà validées. Distinguer erreurs d’installation, de fournisseur et de résultat périmé.                                                                |
| 53–55            | P03, PR05–07, ST10 : traiter JSON, backup et .qc séparément ; publier le rapport des règles CSS incompatibles et essayer le passage QC2 via V3. Les sources manquantes restent relocalisables.                                                                            |
| 57–60            | EX01–13, X01–04 : compléter ensuite, un profil ou une intégration à la fois, alpha, plages par sens, fonds aléatoires, export de lot, miniature et publication YouTube. Tester annulation et refus de permission pour chaque destination.                                 |
| Études différées | Q04 : décision d’alignement local Android après mesures sur deux SoC. V01 : chroma key après validation de la composition alpha. I03 : création par prompt après parité. iOS : qualification distincte après la livraison desktop/Android.                                |

## Socle de montage

La table ci-dessous détaille les commandes introduites dans le parcours numéroté. Les numéros TL,
ME, MO, ST et PR sont les identifiants historiques du registre ; les repères MT identifient les
décisions de montage de la V4, y compris les extensions. Une base de parité est indiquée seulement
pour le comportement déjà observé. Les usages de référence sont le raccord compensé de Premiere et
les opérations insert, overwrite, roll et ripple de Resolve.
[Premiere — ajuster un raccord](https://helpx.adobe.com/premiere/desktop/edit-projects/trim-clips/perform-rolling-edits.html)
· [DaVinci Resolve — montage](https://www.blackmagicdesign.com/products/davinciresolve/edit)

| Jalon / capacité                             | Parité et comportement retenu                                                                                                                                                                                                                                                                                      | Entrée desktop / mobile                                                                                                         | Vérification observable                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 16–18 • MT01 Sélection et précision          | Base TL01, TL03, TL06. Ajouter sélection rectangulaire et déplacement de la sélection d’une image. Aimantation activable sur bords, curseur et repères ; afficher la cible et conserver les écarts internes.                                                                                                       | Outil Sélection, aimant et commandes de pas de la timeline / appui long « Sélection multiple », aimant et boutons ±1 image.     | Avec deux clips non contigus, amener un bord au curseur ; leur distance reste constante. Aimant coupé, une position proche reste libre.                                                                               |
| 13, 18–20 • MT02 Liaison A/V                 | Base TL02 pour l’ajout de flux ; relation d’occurrences persistante et propagation des gestes = extension V4. Appliquer la [matrice des gestes](organisation-editeur.md#gestes-sur-un-média-son-et-image).                                                                                                         | Dépôt standard et menu contextuel du clip / insertion au curseur et appui long.                                                 | Deux dépôts d’un MP4 forment deux paires distinctes. Déplacer, rogner, scinder, supprimer et délier ; vérifier undo/redo et réouverture.                                                                              |
| 19–20 • MT03 Coupes ordinaires               | Base TL03–04. Couper la sélection au curseur, rogner au bord, copier/coller, supprimer en laissant un vide. Extension : dupliquer au curseur avec nouveaux IDs. Les commandes coraniques de transfert de mots restent explicites.                                                                                  | Ciseaux et menu Édition / feuille du clip et poignées.                                                                          | Scinder puis dupliquer une occurrence : sourceInUs et fin source sont corrects ; le reste de la timeline conserve sa position.                                                                                        |
| 21 • MT04 Pistes et protection               | Extension sur TL01 : ajouter piste typée, renommer, réordonner, verrouiller l’édition, rendre une piste vidéo invisible ou audio muette pour lecture **et** export. Retirer une piste vide directement ; sur piste occupée montrer les occurrences affectées, y compris partenaires liés, avant toute suppression. | En-tête de piste et menu Pistes / toucher l’en-tête pour ouvrir les mêmes contrôles.                                            | Verrouiller la piste audio, tenter de rogner son partenaire vidéo : zéro changement. Masquer un fond puis exporter : même composition que le moniteur.                                                                |
| 22 • MT05 Prélever depuis la source          | Extension sur ME01/MO01. Ouvrir un média dans le moniteur source, marquer entrée/sortie, insérer la plage au curseur ou à la fin ; les marques de source sont propres à la session.                                                                                                                                | Double-clic au chutier, I/O dans le moniteur source / toucher « Prélever » et deux poignées.                                    | Prélever [2 s,5 s) d’un média synchrone et ajouter à la fin : deux occurrences liées de 3 s, sourceInUs correct, original intact.                                                                                     |
| 23 • MT06 Insérer, écraser et fermer un vide | Extension. Insérer ouvre une place et décale l’aval des pistes ciblées. Écraser remplace la plage sur ces pistes, conserve les parties externes et leurs offsets. Supprimer avec propagation referme la durée retirée ; supprimer normalement conserve le vide.                                                    | Choix explicite au dépôt et menu du vide / feuille « Insérer », « Écraser » ou « Fermer le vide », aperçu des pistes affectées. | Insérer 2 s décale de 2 s ; écraser les mêmes 2 s garde la position des clips suivants. Un partenaire lié hors cible est inclus dans la portée annoncée ou toute l’opération est refusée.                             |
| 24 • MT07 Ajuster un raccord                 | Extension sur TL03. Raccord compensé (roll) : déplacer la coupe entre deux voisins en maintenant leurs bornes extérieures. Rognage avec propagation (ripple) : déplacer l’aval de la variation de durée sur les pistes ciblées.                                                                                    | Menu du raccord et poignées / toucher le raccord puis choisir le mode et le pas.                                                | Roll de trois images : durée totale constante ; ripple de trois images : aval décalé de trois images. Refuser en bloc si manque de réserve source ou piste verrouillée.                                               |
| 17 • MT08 Repères et navigation              | Extension sur TL01/MO01. Poser un repère de séquence nommé, sauter au repère ou raccord précédent/suivant. Les repères absolus restent fixes après déplacement d’un clip.                                                                                                                                          | Règle de timeline, menu Navigation / toucher la règle et ouvrir la liste.                                                       | Nommer deux repères, déplacer un clip et rouvrir ; les temps des repères sont identiques.                                                                                                                             |
| 25, 38 • MT09 Aspect d’un plan               | Base ST05 pour cadrage et rotation du fond. Étendre à chaque occurrence vidéo : position, échelle, rotation, opacité puis luminosité et contraste avec remise à zéro par réglage.                                                                                                                                  | Inspecteur Image du membre vidéo / feuille Aspect.                                                                              | Réutiliser la source deux fois, corriger la seconde. Comparer les images avant/après au même PTS en aperçu et MP4 ; la première reste identique.                                                                      |
| 27 • MT10 Transitions                        | Base ST05 pour fondu/crossfade. Étendre au raccord de deux plans sur la même piste avec durée éditable, centrée sur la coupe. Dissolution progressive d’image ; fondu audio réglé sur le raccord audio. Cible et durée explicites, distinctes du lien de déplacement.                                              | Sélection du raccord → Transition / toucher le raccord et saisir la durée.                                                      | Les plans ont assez de réserve de chaque côté : première image, milieu et dernière image correspondent à la rampe dans les deux sorties. En cas de réserve insuffisante, proposer la durée maximale avant validation. |
| 55 • MT11 Échange éditable                   | Parité P03/PR05/ME02 ; appliquer le format natif aux deux modes. Décoder une copie source embarquée ou résoudre une référence pour toutes ses occurrences.                                                                                                                                                         | Projet → Exporter le projet / menu Projet, puis sélecteur système.                                                              | Passer E1 et E2 sur un autre ordinateur, en conservant la paire A/V et l’édition du projet importé.                                                                                                                   |

**Règle de portée des montages avec propagation.** Montrer à l’avance les pistes ciblées, les
changements de durée et les paires traversées. Un clip média traversant le point d’insertion peut
être scindé avec ses partenaires avant décalage. Une opération qui exigerait de scinder
automatiquement une āya sans règle de mots approuvée demande d’abord une coupe explicite ou un autre
ciblage. Une piste verrouillée ne se décale jamais. Valider les collisions et les liens avant toute
mutation, puis enregistrer une seule commande d’historique.
