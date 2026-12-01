# Éditer une récitation

Consulter le
[diagramme de navigation et la table des commandes desktop/mobile](organisation-editeur.md) pour les
accès, la portée des opérations et les hypothèses à valider.

L’identifiant du clip relie la forme d’onde, le sous-titre et ses traductions. Pour un fragment
coranique, la référence de verset relie aussi le texte arabe à ses éditions publiées. Cliquer sur un
fragment conserve le même identifiant sélectionné dans les trois vues. Le moniteur montre la
composition au curseur, même quand la sélection porte sur plusieurs clips.

## Nouveau projet et timeline mixte

Le premier écran propose **Récitation du Coran** (« Choisir et caler des versets ») et **Vidéo à
sous-titrer** (« Sous-titrer un média parlé »). Après le choix, importer un média et entrer dans le
même éditeur. Le premier parcours ouvre le sélecteur d’āya et les mots ; le second place le curseur
dans un champ de texte libre. Les presets facultatifs Khutba, Cours et Poème sont accessibles dans
les réglages du projet. Une fois les étapes 28–30 réalisées, le menu Ajouter propose les deux
contenus dans les deux parcours. Les assistants apparaissent lorsqu’ils deviennent disponibles.

| Geste dans la khutba                                   | Desktop                                                                                                                                                                            | Téléphone                                                                                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Corriger la phrase transcrite (ou saisie à l’étape 28) | Dans Sous-titres, écouter la ligne, éditer le texte puis valider. La même sélection reste sur la forme d’onde.                                                                     | Toucher le clip « Texte libre », ouvrir Modifier dans la feuille basse ; refermer le clavier pour réécouter.                                    |
| Isoler le passage suivant                              | Poser une coupe si nécessaire, sélectionner le passage puis « Rattacher à une āya ». L’inspecteur présente lecture, sourate, verset et mots. Comparer les mots choisis, confirmer. | Sélectionner le passage dans la même timeline, ouvrir Actions → Rattacher. La feuille affiche le sélecteur puis rend le moniteur au même temps. |
| Utiliser une traduction publiée (étape 34)             | Dans Traductions, choisir l’édition et les bornes de l’extrait pour ce fragment. La ligne voisine conserve son texte libre.                                                        | Feuille du fragment → Traduction → Édition publiée. Toucher les unités, écouter et accepter.                                                    |
| Relire le montage                                      | La tête de lecture traverse « Texte libre » puis « Āya ». Le moniteur, la règle, le style et Exporter restent communs.                                                             | Faire glisser la tête puis lancer lecture ; revenir sur le premier clip retrouve le clavier libre, sur le second les mots référencés.           |

Pour un travail automatique ultérieur, ouvrir « Transcrire », « Traduire » ou « Détecter les
références » dans Sous-titres/Traductions. Montrer les propositions à côté du texte existant,
écouter le passage, sélectionner les lignes à appliquer. Sur téléphone, montrer une proposition à la
fois avec précédent/suivant et un récapitulatif avant confirmation. Une citation incertaine peut
rester du texte libre.

## Poste desktop

```text
Projet ▾   Montage   Sous-titres   Traductions     Annuler   Exporter
┌ Bibliothèque ─────┬ Moniteur de sortie ─────────┬ Inspecteur ─────┐
│ Récitation        │                             │ Fragment 2:5   │
│ Fonds             │        cadre vidéo          │ Mots 1–3       │
│ Incrustations     │                             │ Entrée / sortie│
│ + Importer        │  ◀   Lecture   ▶   00:04.0  │ Aspect ▸       │
├───────────────────┴─────────────────────────────┴────────────────┤
│ Incrustations     [nom]                                         │
│ Versets           [2:4          ][2:5 a][2:5 b           ]       │
│ Fond              [                     boucle ↻         ]       │
│ Récitation        ▂▅▆▃▁▃▆▅▃▁▂▇▅▂▁▅▆▃▁▅▆▅▃▁▂▇▅▂▁                  │
└──────────────────────────────────────────────────────────────────┘
```

Sous-titres remplace le chutier par la liste des fragments, leur référence, confiance, vérification
et filtre « à revoir ». Traductions élargit cette liste en tableau source / fragment traduit / état,
avec une seule édition active éditable et les autres consultables. L’inspecteur présente la plage de
mots et le texte source intégral. Le moniteur et le transport gardent leur position lors d’un
changement d’espace. Poignées pour agrandir les panneaux, plein écran pour relire. Double-clic sur
une ligne cale le curseur. Maj étend une sélection contiguë, Ctrl/Cmd ajoute un élément. Une action
collective annonce son étendue.

## Poste tactile

```text
‹ Projets       Nom du projet        Exporter
┌──────────────────────────────────────────┐
│               aperçu ajusté              │
└──────────────────────────────────────────┘
           ◀    Lecture    ▶      00:04
  [2:4       ][2:5 a    │][2:5 b     ]
               ▂▅▇▃▁▃▇▅▃│▁▂▆▃
┌ Fragment 2:5 • mots 1–3              ▴ ┐
│ Écouter     Scinder      Modifier       │
└────────────────────────────────────────┘
  Médias     Montage    Sous-titres    Traductions
```

Un tap sélectionne, deux doigts zooment autour du point touché, le balayage horizontal parcourt le
temps. Appui long ouvre les actions, poignées larges et champs numériques doublent le glisser. La
feuille basse passe du résumé à l’édition pleine hauteur. Avec clavier virtuel, épingler référence
et écoute au-dessus du champ. Retour ferme le clavier, puis la feuille, puis propose de quitter.
Paysage ou tablette : inspecteur latéral dès que le texte et l’aperçu restent lisibles. Taille cible
des commandes tactiles 48 dp, ordre de focus explicite, état et erreur en texte. Interface miroir en
arabe, axe temporel toujours croissant vers la droite. Police d’interface sobre, fond graphite,
texte ivoire, repère de lecture cuivre et sélection turquoise bordée. Réserver la police coranique
au contenu et conserver la hauteur des diacritiques.

## Parcours observables

1. **Première vidéo.** Projet vide : le moniteur contient « Importer une récitation ». Le sélecteur
   ouvre un fichier local. Dès la sonde réussie, montrer la durée et la forme d’onde en cours de
   calcul. L’inspecteur du clip propose écouter et couper. Le guide dans l’éditeur pointe ensuite «
   Placer un verset » : choisir lecture, aya et mots, poser entrée/sortie en écoutant, voir
   immédiatement le texte sur fond uni. Exporter ouvre un résumé (plage, dimensions, MP4 avec audio,
   destination). Lancer, suivre la progression, ouvrir le fichier. Chaque étape du guide est
   ignorable et reprenable à partir de l’état du projet. Les options de codec et d’effets restent
   repliées.
2. **Segmentation.** Sous-titres → Générer → choisir audio, lecture et traitement disponible,
   afficher la destination de l’audio avant envoi cloud. Indiquer préparation, analyse, puis
   résultat à relire. Annuler laisse les clips précédents. Écouter en boucle une ligne signalée.
   Déplacer une poignée temporelle pour recaler le début, saisir le temps pour affiner. Scinder au
   curseur propose la frontière de mot alignée avec sa référence. Montrer les deux fragments et
   leurs éditions à revoir. La sélection révèle mots, source d’alignement, timings, vérification et
   annulation. Appliquer le lot forme une action d’historique.
3. **Traduction d’un fragment.** Depuis ce signalement, ouvrir Traductions sur le même clip. Choisir
   l’édition, voir le verset source complet, la sélection héritée et les deux extraits voisins.
   Écouter, sélectionner les unités traduites ou corriger librement, comparer l’aperçu RTL. «
   Proposer un découpage » prévisualise les plages par fragment, permet d’accepter/corriger/refuser
   individuellement. Afficher les brouillons concurrents avant remplacement. Valider chaque fragment
   retire son indicateur ; annuler restaure texte, plage et statut ensemble.
4. **Habillage et sortie Android.** Dans Médias, importer un fond depuis le sélecteur système. Son
   tap donne remplir/ajuster, point de cadrage et boucle jusqu’à la fin de la récitation. Ajouter
   une image au-dessus, la positionner par poignée ou champ. Sélectionner le texte dans l’aperçu
   ouvre police, taille, couleur et portée (fragment, édition ou projet). Prévisualiser le raccord
   de boucle et le fondu. Exporter → MP4 → destination. Pendant le traitement afficher phase et
   annulation ; à la fin ouvrir ou partager l’URI publiée. Si publication refusée, proposer une
   autre destination à partir du résultat privé.

## États et clavier

Progression indéterminée pendant sonde, puis durée traitée / totale. Une erreur de police pointe
l’édition concernée et propose sa résolution. Pour un média disparu, afficher le clip hachuré et «
Relier ». Un moniteur en pause garde son image au seek. Échap quitte le plein écran ou annule un
geste. Espace lit/pause, flèches avancent d’une image, I/O posent les bornes, Ctrl/Cmd+Z annule,
Maj+Ctrl/Cmd+Z rétablit. Un champ texte conserve ses raccourcis d’édition. Afficher les commandes
remappables et fournir pour chacune une action de menu. Au changement de tâche, restaurer focus,
sélection, échelle et position. Tester le premier parcours au clavier seul et à une main.

Dans Montage, le dépôt d’un média audiovisuel place par défaut son et image sur leurs pistes et met
en évidence leur liaison. Clic droit ou appui long sur l’un des clips donne « Délier l’audio et la
vidéo ». Le détail des gestes et des portées de l’inspecteur figure dans
[la matrice des opérations](organisation-editeur.md#gestes-sur-un-média-son-et-image). Pour
transmettre le montage à un autre éditeur, ouvrir Projet → Exporter le projet et choisir « Projet
sans médias » ou « Projet avec médias ». Pour obtenir un MP4, ouvrir Livrer → Vidéo finale.
