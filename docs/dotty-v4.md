# Dotty dans l’éditeur V4

## Ce que couvre le contrat 2

Dotty reçoit le contexte de l’écran, les ressources du projet et le catalogue des opérations. Le
modèle peut demander des précisions en lecture seule. La réponse propose des valeurs. Le clic sur
Appliquer déclenche une nouvelle validation dans QC. Une modification de la cible ou des différences
oblige à réexaminer la proposition. Les liens ne modifient pas le projet.

Les nombres de propriétés désignent des définitions admissibles dans le catalogue. Le type du
projet, le contenu de la piste, les réglages hérités, les verrous et les ressources locales
réduisent les possibilités. Ces nombres ne mesurent ni la couverture de tous les boutons de
l’application ni la qualité du rendu.

| Entrée de l’éditeur                       | Lecture et commande                                                                                                          | Portée et conditions                                                                                                                    | Aperçu et vérification                                                                                                                             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accueil, paramètres, onglets, inspecteurs | destinations, recherche de passages par référence, texte, occurrence, temps et statut                                        | Routes présentes et cibles vérifiées à l’ouverture. Aucun changement de contenu                                                         | Lien direct. Tests API de pagination et de recherche, essai sur 10 000 sous-titres                                                                 |
| Projet, composition                       | project/name, global, hidden, above, below. 67 des 73 définitions globales                                                   | Projet ouvert, nom valide, calques existants, dimensions et ordre autorisés                                                             | Différences, copie de la scène, historique du projet                                                                                               |
| Style des pistes Quran et Speech          | 94 des 100 définitions de sous-titres. Valeurs, listes, couleurs, dimensions et plages validées                              | Piste complète par défaut. Sélection explicite ou sous-titre précis, éditions distinctes, portée temporelle si prise en charge          | Tests de deux couleurs, portée locale, écran, verrou et sérialisation                                                                              |
| Texte personnalisé et Speech              | 37 des 40 définitions personnalisées. part pour texte ou citation                                                            | Identifiant stable de portion, style local. Les portions coraniques, notes protégées et références restent intactes                     | Texte avant et après. Tests de conservation des identifiants et d’injection                                                                        |
| Animations                                | 12 familles, 158 variantes. fade et animation par emplacement, entrées, sorties et piles                                     | Réglages compatibles. Une durée explicite conserve les autres valeurs et désactive la synchronisation automatique incompatible          | Six instants de la scène. Tests générés des variantes et régression 500 vers 750 ms                                                                |
| Effets d’écran                            | 20 familles. screen par type ou instance, ajout, réglage, retrait et placement                                               | Contrôles de la définition native, valeurs bornées                                                                                      | Copie de la scène et tests des bornes. Pluie derrière le texte dans la demande composée                                                            |
| Montage                                   | 26 paramètres de clip et fondus. move, trimStart, trimEnd, split, duplicate                                                  | Clip du projet, piste modifiable, temps en ms, espace libre et contraintes du plan natif. Une opération structurelle à la fois          | Tests des bornes, du déplacement, des collisions, de la découpe et de l’annulation                                                                 |
| Transitions                               | transition sur la coupe entre deux médias. 15 effets vidéo, 3 audio, durée en ms et alignement. Ajout, modification, retrait | Même piste, clips adjacents, sources assez longues, validation des deux clips et de la durée exacte                                     | Six instants autour de la coupe. Tests du catalogue, des 15 variantes vidéo, du retrait et de l’annulation. Le son reste à écouter dans le lecteur |
| Sous-titres                               | split avec alignement, splitKeep avec répétition, mergeVisual et unmergeVisual                                               | Deux segments voisins compatibles pour la fusion, une couche à la fois. Aucun texte coranique généré                                    | Texte, intervalle et groupe. Tests des bornes, de la continuité et du refus des répétitions intégrales                                             |
| Traductions et presets                    | translations/add et translations/preset. Source du style et édition cible distinctes                                         | Édition installée et non personnelle, preset local compatible. Apparence statique, sans changer police, direction, riwayah ou animation | Ajout avec style en une action. Test avec une édition locale simulée et annulation                                                                 |
| Export                                    | export/settings, plage, exclusions, récitation, cadence, codecs, qualité et formats disponibles                              | Selon produit et plateforme. L’ouverture du parcours Export laisse le lancement à l’utilisateur                                         | Différences et restauration des réglages. Essai vertical distinct du rendu horizontal sur PC                                                       |
| Lot                                       | batch avec selectedScope ou entireScope, styles statiques de piste                                                           | Demande explicite, portée active et liste des membres stables, mêmes cibles disponibles. Prévalidation de chaque projet                 | Différences par projet et historique collectif. Test de deux projets sur six avec stockage simulé                                                  |

## Où vérifier les limites

- Dans QC, voir [le contrat](../src/lib/services/ai/aiContract.ts),
  [la préparation](../src/lib/services/ai/assistant.ts),
  [les lots](../src/lib/components/ai/batch.ts) et
  [les liens](../src/lib/components/ai/destinations.ts). Les validations métier du projet restent
  déterminantes.
- Dans l’API, src/aiCatalogue.ts contient l’instantané, src/aiResources.ts contrôle les cibles et
  src/assistant.ts orchestre la consultation. Les tests de QC et de l’API comparent le même
  condensat du catalogue. Ce contrôle détecte une évolution des définitions répertoriées. Il ne
  détecte pas automatiquement chaque nouvelle commande d’un menu. Si ce test échoue, comparer le
  catalogue produit par QC à l’instantané de l’API, vérifier les nouvelles bornes et synchroniser
  `src/aiCatalogue.ts` avant de mettre à jour l’empreinte de référence dans les deux tests.
- Les régressions sont dans [Dotty.spec.ts](../tests/server/lib/services/ai/Dotty.spec.ts),
  [collective.spec.ts](../tests/server/lib/services/batch/collective.spec.ts) et
  tests/community.test.ts côté API.

## Actions qui passent encore par l’interface native

| Action                                                                                                                                 | Limite et travail restant                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choisir une police, un fichier ou un média externe, installer une ressource                                                            | La disponibilité et le choix local doivent être confirmés. Relier le sélecteur natif à une proposition reprenable après sélection                                       |
| Insérer ou remplacer un passage canonique, recaler des mots sans alignement, modifier une référence                                    | La commande doit résoudre la référence dans le corpus local, reconstruire les liaisons et contrôler la riwayah. La génération du texte est exclue                       |
| Transcrire, relancer les assistants de traduction, de découpage ou de mise en évidence, valider une relecture                          | Conserver la sélection, les validations humaines et la confirmation de chaque outil. L’enchaînement direct depuis le chat reste à intégrer                              |
| Créer et enregistrer un preset complet, importer des calques, remplacer une composition complexe                                       | Le mapping implémenté concerne le style statique d’une traduction. Les autres cas nécessitent la résolution des dépendances du preset et un aperçu complet              |
| Ajouter des pistes et des médias, ajuster les courbes et contrôles spécialisés de transition, éditer toutes les images clés des effets | Élargir les plans natifs et les comparaisons temporelles. Une vignette ne vérifie pas le mixage audio                                                                   |
| Appliquer aux lots des montages, variantes, animations ou exports                                                                      | L’écriture collective est bornée aux styles statiques pris en charge. La reprise sur panne de stockage multi-projet ne garantit pas une transaction atomique sur disque |
| Envoi, publication, achat, export réel, suppression définitive                                                                         | Confirmation native permanente. Aucun accès libre au système, au réseau, aux commandes ou au code exécutable                                                            |
