# Recette et mesures comparatives

Les seuils proposés servent à comparer les résultats dans les mêmes conditions. Consigner ce qui a
été mesuré, sur quelle plateforme et avec quel build. Le microbenchmark FFmpeg isolé figure dans le
[dossier de rendu](rendering-and-export.md).

## Corpus reproductible

| Cas             | Préparation et intérêt                                                                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Court parlé     | MP4 de 8 s avec voix autorisée et mouvement visible, 1280×720, 30 i/s, audio à 48 kHz. Une phrase libre de 1 à 6 s.                                                                                                          |
| Court récité    | Récitation locale autorisée de 8 s, fond uni, un fragment de 1 à 6 s. Même profil d’export que Court parlé.                                                                                                                  |
| Synchronisation | Piste synthétique avec flash et impulsion sonores aux mêmes instants (1, 4 et 7 s). Variante à 30000/1001 i/s, avec origines A/V distinctes.                                                                                 |
| Fond            | Source UHD 3840×2160 à damier, repères de bord, rotation et ancre décentrée. Sortie 1920×1080, puis portrait.                                                                                                                |
| Boucle          | Fond de 2 s avec compteur incrusté sur récitation de 9 s. Sonder autour de 2, 4, 6, 8 s et à la fin. Ajouter deux sources en fondu pour tester le chevauchement.                                                             |
| Texte           | Deux fragments d’une même āya, une occurrence répétée, des traductions RTL et française éditées, exemple CJK, deux mots horodatés, diacritiques et calques qui se croisent.                                                  |
| Long            | Générer au moins 1 500 fragments de 0,25 s avec trois changements mot à mot chacun, puis ajouter silences et images clés. Compter les changements effectivement rendus et doubler la durée pour vérifier le plateau mémoire. |
| Réel privé      | Rejouer localement un projet V3 représentatif comportant plus de 1 000 entrées de sous-titres. Conserver hors dépôt noms, chemins, texte, captures et empreintes privées.                                                    |

Versionner les scripts et entrées autorisées utilisés comme références. Pour comparer V3 et V4,
recréer le même montage synthétique dans chaque éditeur et relever les bornes correspondantes.

## Recettes par jalon

| Recette                                                               | Condition de passage proposée                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1b · Premier montage parlé (02)                                      | Sur poste desktop et Android physique, choisir « Vidéo à sous-titrer », importer Court parlé au chutier, le déposer, ajouter puis corriger la phrase. Annuler et rétablir, fermer et rouvrir, vérifier les images avant, pendant et après la phrase, puis publier un MP4. Un lecteur externe restitue l’image, la voix et le texte aux bons instants. Hors réseau, avec corpus indisponible, le compteur d’accès au corpus reste à zéro, y compris au lancement et à la réouverture.                                                                                                                    |
| V1 · Première récitation (03)                                         | Sur une installation propre et hors réseau, importer Court récité, poser le fragment à partir des ressources locales qualifiées, annuler et rétablir, sauvegarder, rouvrir et exporter. Vérifier le fichier dans un lecteur distinct. Pour V1 et V1b, sonder AVC/AAC, 240 images à 30 i/s pour 8 s et durée à une image près. Android couvre le fournisseur système lent, un URI non seekable et le refus suivi d’une sélection réussie.                                                                                                                                                                |
| V-mixte · Parole et récitation (03, puis 05)                          | Dans une khutba, corriger la phrase libre puis rattacher un autre clip à une āya. Vérifier ID, temps, style, lecture, plage de mots et unités de traduction publiées. Annuler, rétablir, rouvrir et comparer moniteur et MP4 aux mêmes PTS autour de la coupe. Au jalon 05, rejouer avec les propositions MB02–MB06. Ignorer une ligne incertaine et vérifier qu’une réponse périmée ne modifie aucun clip.                                                                                                                                                                                             |
| V2 · Fidélité et temps (dès 02)                                       | Capturer le moniteur à la résolution projet et sans guides. Extraire les images du fichier par index de présentation. Comparer géométrie des boîtes (≤1 px), ordre Z, texte, mot actif et glyphes exacts. Après normalisation de la gamme et de l’espace couleur, cible SSIM ≥0,98 sur la zone de texte et le cadre entier, complétée par inspection des diacritiques au jalon 03. Mesurer l’écart flash/impulsion et la dérive finale (≤1 image) en tenant compte du priming AAC. Tester seek arrière, jonction exacte et dernière image. Vérifier l’alpha quand une sortie transparente est proposée. |
| V3 · Débit et mémoire (mesure initiale en 02, charge complète dès 04) | Chronométrer commande → fichier public lisible. Distinguer sonde, décodage ou capture, conversion, composition, encodage et publication. Relever taille temporaire max, occupation en octets par file, temps bloqué et durée export/durée montage. En ralentissant l’encodeur, vérifier l’attente du producteur, le respect du budget et la continuité des PTS vidéo. Doubler Long et comparer le plateau des buffers indépendamment des métadonnées. Cible initiale médiane chaude ≤ V3 pour un résultat de qualité équivalente.                                                                       |
| V4 · Sémantique (dès 03)                                              | Couper un parent traduit et vérifier que les deux enfants conservent une copie indépendante à revoir. Modifier le temps seul et vérifier la stabilité du texte. Transférer un mot, retrouver la correction humaine d’origine et vérifier qu’Annuler restaure les deux côtés. Couvrir les répétitions d’āya, les silences, les limites de page QPC et les traductions RTL selon les fonctions disponibles.                                                                                                                                                                                               |
| V5 · Interruptions (dès 01)                                           | Dès la persistance, interrompre l’écriture et récupérer une génération complète. Aux jalons média, annuler pendant copie, décodage, file saturée, drain et publication. Vérifier un seul résultat final, zéro travailleur résiduel et aucun partiel livré comme terminé. Avant publication, cible d’acquittement <2 s hors E/S système bloquée. Tester disque plein, activité Android recréée, destination refusée et relance.                                                                                                                                                                          |
| V6 · Parité (07)                                                      | Rejouer les critères des fonctions retenues ou remplacées dans l’[inventaire](feature-inventory.md) et le [registre détaillé](registre-parite.md), y compris Minbar. Ajouter les extensions MT de la [feuille de route](implementation-roadmap.md#socle-de-montage). Consigner ID, build, plateforme, attendu, observé et preuve. Relever les retraits et reports assumés comme décisions de livraison.                                                                                                                                                                                                 |

Au jalon 07, rejouer V1 à V6, V1b, V-mixte et E1/E2 sur les builds destinés à la distribution.
Consigner ce qui est automatisé et les contrôles sur appareils ou auprès d’utilisateurs.

## Première passe Windows

La passe utilise Qt 6.10.3 et le backend Qt Multimedia FFmpeg 7.1.3 sous Windows 11.
Le montage parlé a été rouvert et publié avec le corpus indisponible. FFprobe et la
relecture des images et de l’audio ont donné les résultats suivants.

| Sortie | Mesure |
| ------ | ------ |
| V1b complet | AVC 1280 × 720, 30 i/s, 240 images en 8 s, AAC à 48 kHz. Texte présent de l’image 30 à l’image 179. |
| Extrait marqué de V1b | La plage [2 s, 6 s) donne 120 images en 4 s. Le texte [2,5 s, 5,5 s) sur la séquence apparaît de l’image 15 à l’image 104 dans l’extrait. Corrélation PCM avec la source de 0,9998. |
| V-mixte | 480 images en 16 s. Le second extrait retrouve la source audio à la jointure avec une corrélation PCM de 1,0000. |
| Superposition et vides | La piste vidéo supérieure et la somme des deux pistes audio sont retrouvées dans le MP4. Aux trois points mesurés dans les vides, le pic PCM est nul. |
| PNG du moniteur | 1280 × 720. À 1 s, l’image 30 de la source est la plus proche sur la zone hors sous-titre. |

L’APK de débogage ARM64 a été compilé et sa signature vérifiée. La recette de lecture et de
publication via le sélecteur système reste à exécuter sur un appareil Android physique.

## Mesures et décisions techniques

Figer build, OS, pilote, codec effectivement sélectionné, RAM, température initiale, dimensions,
cadence, polices et versions des corpus. Utiliser un profil de test séparé. Pour toute comparaison
V3/V4, utiliser la même plateforme et une sortie comparable. À la qualification, couvrir Windows,
macOS, Linux et Android ARM64 physique. Mesurer sur un appareil Android contraint et un appareil
avec un second SoC. Alterner l’ordre V3/V4 après refroidissement. Relever une passe à cache vide et
la médiane et l’étendue de trois passes à cache chaud.

Pour la mémoire, échantillonner le groupe de processus à 100 ms et compléter avec les pics
disponibles. Relever private bytes et working set sur Windows, footprint sur macOS, PSS sur Linux,
et meminfo ou Perfetto sur Android. Inclure les processus auxiliaires, surfaces et mémoire pilote
quand elle est mesurable. Comparer chaque plateforme à elle-même.

Décider du rendu ou de l’encodage matériel après V2/V3, à dimensions et qualité comparables.
L’import Android utilise la copie privée lors de V1b. Un accès persistant pourra être évalué avec
V1/V5 si le coût de copie devient mesurable. Pour les fournisseurs, tester expiration de clé et
indisponibilité avant activation. Un éventuel port iOS comporte sa propre qualification sur
appareil.

## Essais de conception

| Décision                                           | Protocole                                                                                                                                                                           | Observation                                                                                                                                                                             |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigation et correction (N1/N2/N7, TR01–10, MB01) | Rattacher une āya dans la khutba mixte, déplacer une borne temporelle puis transférer un mot. Refaire en interface RTL au clavier et sur téléphone.                                 | Le participant peut prédire quel texte, extrait et timing va changer. Comparer avec le manifeste et le résultat après annulation.                                                       |
| Revue (N3/N8, MB02–06)                             | Préparer trois propositions. Modifier une cible, déplacer la sélection, puis annuler pendant une réponse tardive.                                                                   | Le groupe périmé est signalé, le groupe indépendant reste disponible et la réponse tardive ne s’applique pas.                                                                           |
| Effets (N4, TL11)                                  | Sur deux occurrences d’un même signal, empiler clarté et écho sur la seconde, inverser, désactiver, réactiver et chercher au raccord.                                               | Comparer le PCM avant encodage à fréquence, canaux et PTS égaux (cible d’écart maximal ≤1 unité PCM16 pour la référence CPU). Vérifier l’autre occurrence et écouter la coupe de queue. |
| Chutier et moteurs (N5/N6, ME02/CO07–10)           | Retirer une occurrence puis retirer la source. À part, présenter un moteur prêt, un modèle absent et un fournisseur sans clé. Choisir le mode hors ligne puis annuler l’alignement. | L’utilisateur peut déterminer quels clips seront affectés et pourquoi un moteur est indisponible.                                                                                       |

## Recettes des choix produit

| Cas                                            | Vérification                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entrée et sortie de séquence (04)              | Retrouver la deuxième occurrence d’une āya répétée, marquer une entrée et une sortie sur la règle, puis ajouter la plage à la file. Déplacer ensuite la sélection d’export et vérifier que le job déjà ajouté conserve sa plage. Les clips gardent leurs temps pendant le marquage.                                                                                                           |
| Garder uniquement la sélection (04)            | Marquer [30 s, 47 s) dans un montage avec audio, vidéo et sous-titres. Garder la plage. Vérifier la coupe des clips aux bornes, les 17 s à partir de 0, les vides internes et la synchronisation. Annuler une fois pour retrouver le montage d’origine. Refaire avec une piste verrouillée affectée et vérifier le refus de l’opération complète.                                             |
| Hifz (04)                                      | Sur 40 versets alignés, répéter par verset et par groupe avec un nombre et des pauses différents. Comparer le plan prévu, les occurrences audio et textuelles, les temps mot à mot, le montage rouvert et le MP4. Annuler la transformation en un geste et vérifier l’intégrité du fichier source.                                                                                            |
| Début après un silence (03)                    | Le sous-titre précédent finit à 5 s. Placer « Début du prochain sous-titre ici » à 7 s et valider à 10 s. Rejouer avec le bouton puis avec Maj+I et un raccourci personnalisé. Vérifier le même résultat, soit le vide entre 5 et 7 s, le clip [7 s, 10 s) et l’effacement du repère. Une validation invalide laisse le repère disponible.                                                    |
| Traduction de récitation et de parole (03, 05) | En récitation, écouter, cliquer sur les unités de l’édition, ajuster la plage, valider au clavier et vérifier l’amorce du fragment suivant non verrouillé. Vérifier RTL et les unités d’une édition sans espaces. En vidéo parlée, corriger la transcription puis sa traduction avec l’outil de parole. Dans un projet mixte, changer de clip et vérifier les commandes proposées.            |
| Fusion d’affichage (03)                        | Rejouer quatre jonctions où seuls l’arabe, une édition traduite, les deux ou aucun texte sont identiques. Vérifier le défaut indépendamment pour chaque édition, puis désactiver la fusion et ajouter une exception locale. Un vide et un changement de présentation perceptible interrompent le groupe. L’aperçu et le MP4 préservent les temps, la recherche et le surlignage du mot actif. |
| Assistance sans clé (05)                       | Pour le découpage de traduction, copier le prompt et coller une réponse invalide, puis une valide. Vérifier un diagnostic, la revue du résultat et l’application annulable. Rejouer avec le gras, le mot à mot et chaque autre action textuelle assistée. Une clé ou un appel direct au fournisseur ne fait pas partie du parcours manuel.                                                    |
| Stock et galerie (05)                          | Avec un profil vierge, chercher et importer depuis Pinterest. Activer Pexels et Pixabay séparément par leur clé. Parcourir, prévisualiser, aimer, télécharger, appliquer et publier un style V4, avec reprise après erreur. Vérifier la distinction des catalogues et la disponibilité des styles locaux lors d’une panne réseau.                                                             |
| Sorties et Quran ID (07)                       | Vérifier le SRT/VTT en Unicode et en glyphes QPC sur demande, avec la bonne police. Ouvrir les exports avancés pour un PNG par sous-titre et retrouver le lien vers l’éditeur de miniatures. Se connecter avec Quran ID, poser un signet, confirmer la confidentialité de la note et publier une réflexion par action explicite après relecture.                                              |

## Recette des liens et du transfert éditable

**MT02 (02 puis 04).** Déposer deux fois le même MP4 avec un claquement audible et une image repère.
Vérifier quatre occurrences et deux paires distinctes pour le même asset. Quand les gestes sont
disponibles, déplacer, rogner, scinder et supprimer la moitié droite d’une paire, avec annulation et
rétablissement après chaque geste. Contrôler les offsets, le repère sonore, l’autre paire et les
sous-titres. Tenter une coupe avec un partenaire verrouillé puis hors intersection des flux. Le
projet reste identique après chaque refus. Délier, modifier le son, supprimer la vidéo et annuler.
Rouvrir une fois lié et une fois délié, avec les mêmes IDs et le même rendu.

**E1 • Projet sans médias (06).** Créer un projet mixte avec deux montages du même MP4, une paire
liée et une occurrence indépendante rognée avec effets. Vérifier l’absence de fichiers source dans
le paquet. Sur un autre poste, ouvrir avec un profil vierge et les sources déconnectées. Contrôler
temps, offsets, flux, pistes, liens et effets des clips hors ligne. Refuser un fichier homonyme de
mauvaise empreinte, puis choisir la bonne source une seule fois. Contrôler toutes ses occurrences,
modifier le projet, sauvegarder et rouvrir.

**E2 • Projet avec médias (06).** Partir de la même révision que pour E1. Vérifier le même manifeste
de projet et un fichier par asset, avec taille et empreinte attendues. Sur le second poste, importer
uniquement le paquet, vérifier les chemins privés résolus, lire, rogner, enregistrer et rouvrir.
Vérifier le refus d’une archive dont une entrée déclarée manque avant publication. Sur Android,
répéter la sélection de fichier et, pour E1, la relocalisation par URI système.

**Comparaison des sorties (07).** Réexporter E1 après relocalisation et E2 après import, à la
révision d’origine avant retouche. Comparer à l’export du poste initial selon V2.
