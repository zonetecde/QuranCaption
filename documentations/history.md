# Historique par session

`ProjectSession.history` possède les transactions et les deux piles, limitées ensemble à 100
commandes. `ProjectHistoryManager` branche le projet ouvert sur les boutons, les raccourcis et la
prévisualisation. Une commande sur un document en mémoire utilise directement
`history.track(label, mutation)`. Sur une piste ou un clip,
`editDocument(instance, label, mutation)` utilise le journal de l'instance par association faible.
Une référence liée à un autre historique est refusée. Les objets préparatoires détachés restent
modifiables sans affecter l'éditeur.

## Invariants

- Modifier le document fourni par la session. Les dictionnaires et tableaux passent par des proxies
  paresseux. Les instances sérialisables conservent leur identité et leurs accesseurs réactifs.
  Chaque instance mutable appartient à une seule session. Les constantes partagées sont immuables.
  La lecture d'un fichier rattache ses pistes à la session avant de les exposer aux composants.
  L'ouverture de l'éditeur rattache aussi les clips déjà référencés.
- Un geste conserve la première valeur de chaque couple objet/champ modifié, y compris les
  suppressions et la longueur des tableaux. Un retour à la même valeur ou référence annule la
  différence. L'annulation et le rétablissement échangent les valeurs en place. Les déplacements
  dans un tableau coûtent le nombre d'indices déplacés. Un remplacement de collection retient
  l'ancienne collection.
- `begin` ouvre un niveau. `commit` propage les différences au parent. `cancel` restaure le niveau
  courant. `track` restaure aussi sur exception. Une nouvelle commande effective efface Redo. Dans
  `createTimelineDrag`, seul le relâchement du pointeur propriétaire valide la transaction. Échap,
  `pointercancel`, la perte de focus de la fenêtre, le démontage et la fermeture de l'éditeur
  annulent le geste. Un toucher sans déplacement ne crée aucune entrée.
- L'état d'interface reste hors du document. `history.assign` rattache un effet précis à une
  commande, comme l'identité du préréglage appliqué. La sélection des clips et le zoom restent
  indépendants.
- `track` et `ignore` acceptent des fonctions synchrones. Les anciennes variantes `trackAsync` et
  `ignoreAsync` ont été retirées. Une attente ne doit jamais séparer `begin` de `commit` dans une
  commande. Les gestes ouverts entre événements ont un propriétaire.
- Avant un calcul différé, prendre `history.checkpoint()` ou `projectTask(project)` pour rattacher
  aussi le résultat à la durée de vie de la vue qui a lancé l'opération. Même une réouverture de la
  même instance invalide ce signal. Hors écran ou avec `projectTask(project, true)`, seule la garde
  du document s'applique. Préparer les nouvelles données à part. Tester la garde après la dernière
  attente et appeler `track` dans le même tour. Un échec abandonne la préparation. Il n'y a aucune
  transaction asynchrone à annuler. Un changement concurrent, même annulé, une fermeture, un geste
  ou une écriture directe invalident le résultat. Cette règle conservatrice peut demander de
  relancer une opération après un changement sans rapport. Les projets distincts ne partagent pas ce
  compteur.
- `checkpoint(true)` est réservé au transfert de mots dans un glissement. La même transaction doit
  être au sommet de la pile, même si deux gestes ont la même révision. Le réalignement différé
  revalide aussi les clips, leur provenance et les corrections manuelles avant son envoi. Le
  stockage refuse toute sauvegarde en cours de geste.
- `revision` identifie une version validée et revient à sa valeur précédente après Undo. `markSaved`
  reçoit la révision écrite. `dirty` concerne les commandes. `mutation` compte aussi les écritures
  observées hors commande et les restaurations pour l'autosauvegarde, hors initialisation ignorée.
  Les données natives opaques et les dates doivent être remplacées, pas mutées en place.

## Mesures synthétiques

Windows, Node 22.22.1, Vitest 3.2.4 en mode serveur. Lancer sous PowerShell avec
`$env:QC_BENCH='1'`, puis
`node node_modules/vitest/vitest.mjs run --project server HistoryBenchmark`. Le test courant se
trouve dans `tests/server/lib/services/project/HistoryBenchmark.spec.ts`. Pour reproduire la
référence, utiliser le test et les chemins d'import antérieurs à la réorganisation dans une copie
isolée de `29c6154151614667cd864a844f47e50f6c96abdd`. Le contrôle final de collecte par référence
faible a été ajouté après la mesure initiale.

Chaque clip synthétique dure environ quatre secondes avec deux traductions et huit mots
synchronisés. Les deux colonnes de chaque paire correspondent à la référence puis au journal V4. Les
temps sont en millisecondes. La modification locale remplace un texte. Les dix gestes comportent
chacun vingt écritures de borne. Undo et Redo portent sur le dernier geste.

| Clips | Texte avant / V4 | Dix gestes avant / V4 | Undo avant / V4 | Redo avant / V4 | Tas supplémentaire avant / V4 en octets |
| ----: | ---------------: | --------------------: | --------------: | --------------: | --------------------------------------: |
|    10 |     2,40 / 0,213 |         12,36 / 0,365 |    1,75 / 0,196 |    0,74 / 0,018 |                        542 528 / 55 240 |
|   100 |    10,75 / 0,026 |         76,01 / 0,083 |    5,51 / 0,024 |    5,03 / 0,069 |                       3 966 176 / 5 376 |
| 1 000 |    74,73 / 0,042 |        722,12 / 0,130 |   47,88 / 0,055 |   45,15 / 0,007 |                      39 021 552 / 5 216 |
| 4 000 |   286,48 / 0,028 |      2 915,89 / 0,083 |  196,38 / 0,030 |  197,36 / 0,005 |                     154 347 232 / 5 832 |

Le coût initial de rattachement est mesuré séparément. Pour 4 000 clips, il passe d'environ 0,01 ms
et un écart mémoire négligeable à 38,3 ms et 14 964 864 octets. Les autres objets sont observés à la
lecture. Le banc ne mesure donc pas le coût de consultation de toutes les traductions ni celui du
rendu. Les quatre contenus ont été récupérés par le ramasse-miettes après fermeture dans cet essai.

Un second passage à `b84dea40` sur 4 000 clips donne 36,43 ms et 14 975 368 octets au rattachement,
0,049 ms par modification mesurée, 0,152 ms pour les dix gestes, 0,042 ms pour Undo et 0,006 ms pour
Redo. Le tas supplémentaire après les onze commandes est de 5 832 octets. Les quatre contenus ont de
nouveau été libérés.

Chaque ligne rapporte un passage chronométré avec `performance.now()`. La taille est la différence
de `heapUsed` après deux collectes V8 avant et après les onze commandes. Les petits écarts de tas
fluctuent, parfois jusqu'à une valeur négative sur d'autres passages. Sous 100 ko, retenir surtout
l'absence de croissance visible avec le nombre de clips. Ces mesures n'incluent ni navigateur, ni
GPU, ni stockage et ne constituent pas une mesure de latence sur téléphone.
