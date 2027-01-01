# Simuler l’édition avant une release

Dans le dépôt installé, exécuter `npm run test:simulate` pour 12 scénarios mixtes de 40 gestes, à
partir de la graine 42. Le projet Vitest `simulation` est indépendant de `npm run verify` et du hook
de commit. Il utilise le tutoriel, la première sourate locale, des projets Speech synthétiques, le
véritable historique et le format V4. Les médias sont fictifs. Seules les écritures de résultats
dans `tmp/simulation/` persistent. Le stockage de projet est en mémoire.

## Lancer une campagne

Chaque exemple suppose une nouvelle session PowerShell à la racine du dépôt. Les variables `QC_*`
définies dans une session restent actives pour les commandes suivantes.

```powershell
# Trois heures de montage, en terminant le scénario en cours
$env:QC_PROFILE='media'
$env:QC_SEED='170000'
$env:QC_MINUTES='180'
$env:QC_STEPS='250'
npm run test:simulate
```

```powershell
# Un seul scénario Speech, avec ou sans réouverture au milieu
$env:QC_PROFILE='persistence'
$env:QC_KIND='speech'
$env:QC_SEED='9115'
$env:QC_RUNS='1'
$env:QC_STEPS='90'
npm run test:simulate
```

| Variable     | Effet                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| `QC_SEED`    | Première graine. Le scénario suivant ajoute 1.                                                                  |
| `QC_RUNS`    | Nombre de scénarios. Avec `QC_MINUTES`, la première limite atteinte arrête la campagne.                         |
| `QC_STEPS`   | Nombre de gestes par scénario avant insertion éventuelle d’une réouverture.                                     |
| `QC_KIND`    | `speech` ou `recitation`. Par défaut, les graines paires produisent une récitation et les impaires un discours. |
| `QC_SIZE`    | 0 pour un projet vide, 1 pour le point de départ normal, 2 ou plus pour répéter les sous-titres initiaux.       |
| `QC_PROFILE` | `mixed`, `media`, `subtitles`, `styles`, `async`, `history`, `cycle` ou `persistence`.                          |

`history` alterne séries d’annulations, rétablissements et nouvelles commandes. `cycle` impose 100
modifications de repères, de sous-titres, de textes et de médias, puis 100 annulations et 100
rétablissements. Chaque étape doit changer la révision. `persistence` exécute deux fois les mêmes
commandes avec une seule réouverture supplémentaire à mi-chemin. Il laisse de côté les sélections et
le presse-papiers transitoires. `async` inclut les changements de session, les annulations de gestes
et les éditions qui suivent immédiatement une demande de sauvegarde.

## Diagnostiquer un échec

Le premier défaut arrête la campagne. `tmp/simulation/<profil>-<première-graine>.json` contient la
progression, actualisée tous les 20 scénarios et à la fin. Vérifier `complete` et le code de sortie
de Vitest. `counts` compte les tentatives terminées, `changes` les nouvelles révisions hors
annulation et rétablissement. `applied` et `pairs` indiquent les gestes effectifs et les paires
successives au sein de chaque scénario, en incluant les contrôles d’export, de changement de projet,
d’annulation de geste et de réouverture. Les commandes refusées ou sans effet restent dans `counts`.
La seconde exécution différentielle et les essais de réduction ne gonflent pas ces compteurs.

Le même préfixe suivi de `-failure.json` donne la graine du scénario, le projet initial, les choix
déterministes de chaque commande, l’index fautif à partir de zéro, l’invariant, la pile et les
valeurs comparées quand disponibles. `-reduced.json` propose une trace plus courte en retirant des
blocs de commandes, avec au plus 48 essais de même action et même diagnostic. Le minimum n’est pas
garanti. Si la campagne de montage précédente échoue, rejouer directement la trace réduite.

```powershell
$env:QC_REPLAY='tmp/simulation/media-170000-reduced.json'
npm run test:simulate
```

Le rejeu utilise les paramètres enregistrés et produit un bilan `replay-<graine>.json`. Les
anciennes traces d’échec restent disponibles après un succès. Archiver les traces utiles avant de
relancer le même profil avec la même première graine. Pour reproduire la génération, conserver aussi
la version du code, le profil, le type, la taille et la longueur.

## Ce qui est comparé

Le scénario vérifie le document sérialisé après chaque geste, les références des clips et des
styles, les éditions, les bornes et les liens de mots, les sélections et les piles de 100 commandes.
Les décalages de mots et les temps de calage en secondes sont comparés à la microseconde du montage.
Une réouverture remet à zéro le modèle d’historique et vérifie aussi la progression des traductions
et les références de sourates. La modélisation indépendante porte sur les instantanés et les piles.
Elle ne connaît pas la traduction correcte d’un mot.

Les tests ciblés complètent cette campagne pour les gestes tactiles, les lectures coraniques, les
imports SRT, la duplication de projets, les pannes de stockage et les traitements par lots. Les
gestes de souris et de clavier, l’encodage vidéo et les fournisseurs distants nécessitent des
vérifications distinctes. Voir [les contrôles par risque](../DEVELOPMENT.md#choose-checks-by-risk).
