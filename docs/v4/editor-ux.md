# Éditer une récitation ou une vidéo parlée

Consulter le
[diagramme de navigation et la table des commandes desktop/mobile](organisation-editeur.md) pour les
accès, la portée des opérations et les hypothèses à valider.

L’identifiant du clip relie la forme d’onde, le sous-titre et ses traductions. Pour un fragment
coranique, la référence de verset relie aussi le texte arabe à ses éditions publiées. Cliquer sur un
fragment conserve le même identifiant sélectionné dans les trois vues. Le moniteur montre la
composition au curseur, même quand la sélection porte sur plusieurs clips.

## Nouveau projet et timeline mixte

Le premier écran propose **Récitation du Coran** (« Choisir et caler des versets ») et **Vidéo à
sous-titrer** (« Sous-titrer un média parlé »). Le parcours et le statut du projet restent visibles
dans la bibliothèque après réouverture. Le montage est commun, et chaque parcours ouvre ses outils
de segmentation, d’ajout manuel et de traduction. Importer une source remplit le chutier. La déposer
ou l’insérer au curseur crée les occurrences sur la timeline. Le premier parcours ouvre le sélecteur
d’āya et les mots, le second donne accès au texte libre. Après le rattachement manuel de la phase
03, le menu Ajouter propose les deux contenus dans les deux parcours. Les préréglages Khutba, Cours
et Poème sont accessibles dans les réglages du projet. Les assistants arrivent en phase 05.

Pour illustrer un sous-titre, glisser une image du chutier vers une piste vidéo ou l’insérer au
curseur sur téléphone. Ajuster sa durée avec les poignées de la timeline. Chaque bord peut
s’aimanter à une borne du sous-titre sur sa piste. L’image garde ses propres bornes après le geste.

| Geste dans la khutba                    | Desktop                                                                                                                                                                            | Téléphone                                                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Corriger la phrase saisie ou transcrite | Dans Sous-titres, écouter la ligne, éditer le texte puis valider. La même sélection reste sur la forme d’onde.                                                                     | Toucher le clip « Texte libre », ouvrir Modifier dans la feuille basse ; refermer le clavier pour réécouter.                                    |
| Isoler le passage suivant               | Poser une coupe si nécessaire, sélectionner le passage puis « Rattacher à une āya ». L’inspecteur présente lecture, sourate, verset et mots. Comparer les mots choisis, confirmer. | Sélectionner le passage dans la même timeline, ouvrir Actions → Rattacher. La feuille affiche le sélecteur puis rend le moniteur au même temps. |
| Utiliser une traduction publiée         | Dans Traductions, choisir l’édition et les bornes de l’extrait pour ce fragment. La ligne voisine conserve son texte libre.                                                        | Feuille du fragment → Traduction → Édition publiée. Toucher les unités, écouter et accepter.                                                    |
| Relire le montage                       | La tête de lecture traverse « Texte libre » puis « Āya ». Le moniteur, la règle, le style et Exporter restent communs.                                                             | Faire glisser la tête puis lancer lecture ; revenir sur le premier clip retrouve le clavier libre, sur le second les mots référencés.           |

Pour un travail automatique ultérieur, ouvrir « Transcrire », « Traduire » ou « Détecter les
références » dans Sous-titres/Traductions. Montrer les propositions à côté du texte existant,
écouter le passage et relire chaque proposition. Sur téléphone, montrer une ligne à la fois avec
précédent/suivant et un récapitulatif des groupes à appliquer avant confirmation. Une citation
incertaine peut rester du texte libre.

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

## Prélever un extrait de la séquence

Dans Montage, placer le curseur au début voulu et presser **I**, puis le placer à la fin et presser
**O**. Sur téléphone, les mêmes actions figurent dans le menu **Plage** de la règle. Une bande
colorée matérialise la plage. Le menu **Plage** propose **Exporter la plage**, **Copier la plage**
et **Garder uniquement la sélection**. Cette dernière action coupe aux deux bornes, retire tout ce
qui se trouve avant et après sur la séquence, puis ramène le début de l’extrait à 0. Le montage
initial se restaure avec une seule annulation. **Effacer la plage** enlève les bornes. Ces bornes de
travail sont distinctes des repères nommés et de la sélection du moniteur source. Une recherche de
verset permet de sauter à une occurrence précise, puis de poser les bornes au temps voulu.

## Ajouter manuellement après une pause

Dans Sous-titres, écouter jusqu’au véritable début (X) du prochain fragment, puis cliquer sur
**Début du prochain sous-titre ici**, à côté des commandes de lecture, ou presser **Maj+I**
(raccourci par défaut, remappable). Une petite balise apparaît sur la piste active avec le temps
mémorisé. Écouter jusqu’à (Y), puis valider le verset, les mots choisis ou la phrase. La commande
ajoute le clip sur `[X,Y)` et consomme la balise. Le temps entre la fin du clip précédent et (X)
reste vide. On peut déplacer, redéfinir ou effacer la balise. Une sélection invalide ou une
annulation de la saisie conserve la balise pour réessayer. Sur téléphone, le bouton reste accessible
dans les commandes de saisie de la feuille Sous-titres.

En saisie continue, l’éditeur propose la fin du dernier clip comme départ. Le repère explicite prend
la priorité. L’utilisateur peut aussi renseigner les deux temps ou ajuster le clip à la poignée
après insertion. Les commandes de temps se désactivent pendant la saisie dans un champ.

## Éditeurs de texte et de traduction

Le panneau **Texte** garde la sélection et la tête de lecture communes. En mode **Récitation**,
**Sous-titres** ouvre la recherche de sourate, verset et mots. **Traductions** ouvre l’éditeur dédié
de Quran Caption. Sur desktop, la liste à gauche filtre les fragments et les états de revue. Le
panneau de travail affiche le verset entier de l’édition choisie, les unités cliquables et les
limites des extraits voisins. L’aperçu reste en vue. Cliquer, glisser sur les unités ou étendre la
sélection au clavier. Écouter en boucle, corriger, valider et passer au fragment suivant sans
quitter le panneau. Le découpage assisté reprend au mot disponible suivant dans un fragment
déverrouillé, s’arrête aux unités déjà validées et réutilise un découpage compatible sur une
occurrence répétée. Les raccourcis existants sont repris après établissement de leur liste et
peuvent être remappés. En tactile, la feuille Traductions passe en pleine hauteur avec le fragment
et les commandes d’écoute épinglés au-dessus des unités.

En mode **Vidéo à sous-titrer**, **Sous-titres** présente la transcription, les phrases, la
correction, le réarrangement des coupures et les références détectées. **Traductions** montre la
phrase source et sa traduction segment par segment, avec les états de revue. Les citations et
rattachements coraniques restent structurés. Dans les deux parcours, sélectionner un fragment
coranique dans un projet mixte ouvre ses outils d’édition coranique. L’assistance textuelle propose
**Avec fournisseur** et **Copier le prompt / Coller la réponse**, avec la même revue.

## Fusion visuelle et Hifz

Dans **Projet → Réglages du projet → Sous-titres → Continuité visuelle**, choisir séparément
**Arabe** et **Traductions**. Pour les deux, le défaut est **Si le texte est identique**. Dans
Traductions, chaque édition peut suivre le défaut ou choisir sa propre règle. Une édition peut être
fusionnée alors qu’une autre change au même instant. **Jamais** désactive le comportement. **Même
passage continu** autorise aussi le regroupement des fragments contigus et compatibles d’une même
occurrence de verset. Ce mode concatène les unités sans doublon et garde la progression mot à mot.
Une sélection de clips contigus peut utiliser **Afficher ensemble** pour l’arabe, la traduction ou
les deux, avec aperçu avant validation. Les pistes et la liste gardent les clips individuels. Une
liaison visuelle indique les raccords traités. Un vide coupe le groupe. La fusion automatique
respecte les changements visibles de style et le surlignage au temps du mot.

Dans **Montage → Hifz**, choisir une plage de versets ou de fragments. Le panneau propose le nombre
de répétitions, le mode par fragment, par verset ou par groupes enchaînés, les pauses entre
répétitions et entre groupes en durée fixe ou proportionnelle, et les répétitions d’ouverture ou de
clôture. L’aperçu du plan montre l’ordre, la durée totale et les pistes touchées. **Appliquer**
transforme les occurrences audio et les sous-titres de cette plage dans le projet, avec les mêmes
temps pour les traductions et mots alignés. L’annulation restaure le montage en une action.

## Parcours observables

1. **Vidéo parlée (V1b, phase 02).** Créer un projet, importer le MP4 au chutier, puis le poser sur
   la timeline. Saisir une phrase et ses bornes, écouter, corriger une faute, sauver et rouvrir le
   projet. **Livrer → Vidéo finale** publie le MP4 du projet rouvert. L’ouvrir dans un lecteur
   externe et vérifier image, voix et texte corrigé.
2. **Récitation et projet mixte (V1 et V-mixte, phase 03).** Importer une récitation locale, la
   déposer sur la piste audio, puis utiliser « Placer un verset ». Choisir lecture, aya et mots,
   poser entrée/sortie à l’écoute et vérifier le texte sur fond uni. Dans un projet parlé, isoler un
   passage, le rattacher à une āya et choisir un extrait d’édition avant d’exporter. La phrase libre
   voisine conserve son texte. Le guide reprend depuis l’état du projet et permet de passer une
   étape. Les options avancées restent repliées.
3. **Segmentation (phase 05).** Dans Sous-titres → Générer, choisir l’audio, la lecture et le
   traitement disponible. Afficher la destination de l’audio avant l’envoi cloud. Indiquer
   préparation, analyse, puis résultat à relire. Annuler laisse les clips précédents. Écouter en
   boucle une ligne signalée. Déplacer une poignée temporelle pour recaler le début, saisir le temps
   pour affiner. Scinder au curseur propose la frontière de mot alignée avec sa référence. Montrer
   les deux fragments et leurs éditions à revoir. La sélection révèle mots, source d’alignement,
   timings, vérification et annulation. Appliquer le lot forme une action d’historique.
4. **Traduction d’un fragment.** Depuis ce signalement, ouvrir Traductions sur le même clip. Choisir
   l’édition, voir le verset source complet, la sélection héritée et les deux extraits voisins.
   Écouter, sélectionner les unités traduites ou corriger librement, comparer l’aperçu RTL. «
   Proposer un découpage » prévisualise les plages par fragment pour les relire et les corriger.
   Avant application, montrer les brouillons concurrents et les fragments interdépendants du verset.
   Appliquer ou refuser ensemble ces fragments. Annuler restaure textes, plages et états en un
   geste.
5. **Habillage et sortie Android (phase 04).** Importer un fond dans Médias depuis le sélecteur
   système, le poser sur la timeline puis le toucher pour choisir le cadrage et la boucle. Ajouter
   une image au-dessus, la positionner par poignée ou champ. Sélectionner le texte dans l’aperçu
   ouvre police, taille, couleur et portée (fragment, édition ou projet). Prévisualiser le raccord
   de boucle et le fondu. Dans **Livrer → Vidéo finale**, choisir la destination et ouvrir le MP4
   depuis l’URI publiée. Les contrôles complets de la phase 07 couvrent progression, annulation et
   partage. Si la publication est refusée, proposer une autre destination à partir du résultat
   privé.

## États et clavier

Progression indéterminée pendant sonde, puis durée traitée / totale. Une erreur de police pointe
l’édition concernée et propose sa résolution. Pour un média disparu, afficher le clip hachuré et «
Relier ». Un moniteur en pause garde son image au seek. Échap quitte le plein écran ou annule un
geste. Espace lit/pause, flèches avancent d’une image, I/O posent les bornes dans le moniteur ou la
timeline qui a le focus, Ctrl/Cmd+Z annule, Maj+Ctrl/Cmd+Z rétablit. Un champ texte conserve ses
raccourcis d’édition. Afficher les commandes remappables et fournir pour chacune une action de menu.
Au changement de tâche, restaurer focus, sélection, échelle et position. Tester le premier parcours
au clavier seul et à une main.

Dans Montage, le dépôt d’un média audiovisuel place par défaut son et image sur leurs pistes et met
en évidence leur liaison. Clic droit ou appui long sur l’un des clips donne « Délier l’audio et la
vidéo ». Le détail des gestes et des portées de l’inspecteur figure dans
[la matrice des opérations](organisation-editeur.md#gestes-sur-un-média-son-et-image). Pour
transmettre le montage à un autre éditeur, ouvrir Projet → Exporter le projet et choisir « Projet
sans médias » ou « Projet avec médias ». Pour obtenir un MP4, ouvrir Livrer → Vidéo finale.
