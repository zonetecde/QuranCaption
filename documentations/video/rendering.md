# Moteur vidéo V4 — point de reprise

## Socle commun

`main` réunit le moteur desktop de `fac8dcd5` et les adaptations Android de `84a05b3f`. Les
prototypes `5e33db01` et `6aa50bbe` restent des références historiques. Aucun checkout secondaire
n'est nécessaire pour compiler.

- `src/lib/platform/capabilities.ts` utilise `TAURI_ENV_PLATFORM` fourni à Vite par Tauri. Les
  contrôles de fenêtre, Discord et la mise à jour native sont réservés au desktop. L'alias Android
  de `@tauri-apps/api/path` délègue la résolution des répertoires à une commande asynchrone pour
  éviter un blocage de la WebView. `platform/files.ts` importe les URI de fichiers sélectionnés
  avant leur utilisation dans le projet.
- `src/lib/runes/display.svelte.ts` expose les dimensions, l'orientation et le mode compact sous
  1024 px (seuil Tailwind `lg`). Le clavier modifie la hauteur visible. L'accueil et la disposition
  de l'éditeur vidéo utilisent les classes responsives. La clé de l'éditeur reste l'identifiant du
  projet. Les proportions mobiles et les largeurs desktop coexistent dans les préférences et ne
  changent pas le format des projets.
- L'import d'un média durable passe par `materializeSelectedFile` avec l'identifiant du projet.
  `withSelectedFile` limite la vie des copies Android aux opérations de lecture des archives et
  documents. Seules les copies réalisées par cette opération sont effacées, y compris après un
  échec. La sauvegarde versionnée conserve aussi les lots.
- Le gestionnaire de médias Android diffuse les vidéos par plages HTTP sur l'interface locale. Le
  lecteur de la timeline utilise toujours la surface native. Les traitements de durée, correction
  audio, concaténation, préparation de la segmentation et répétition passent par les adaptateurs
  FFmpegKit ou les binaires desktop. Le téléchargement HLS sur Android prépare une playlist locale
  avant le remuxage.
- Les cinq onglets de navigation restent liés à la même session. Sur écran compact, la barre passe
  sous le contenu, le guide reste indépendant des onglets et l'explorateur de projets s'ouvre à la
  demande. La préférence de visibilité desktop est conservée. Les réglages affichent une liste puis
  une rubrique. La taille des panneaux compacts utilise `editorPanelScalePercent`, sans modifier le
  format de la vidéo.
- L'action `components/shared/modalSheet.svelte.ts` active la feuille et le geste de fermeture selon
  `display.mode`. `platform/android/back.ts` reçoit `onBackButtonPress` de Tauri et traite les
  retours par ordre d'ouverture des panneaux. Redimensionner la fenêtre ne détruit ni la modale ni
  son formulaire. La hauteur visible du clavier est partagée avec les modales hors de la page.
- Les éditeurs vidéo, sous-titres et styles partagent la timeline et le lecteur. Les traductions
  utilisent le même lecteur pour écouter un passage. Voir [Export vidéo](video-export.md) pour le
  coordinateur Android.

## Video Editor et timeline

`VideoEditor.svelte` garde les mêmes instances de l'aperçu, des médias et de la timeline pendant les
changements de dimensions. Le panneau des médias devient un tiroir en mode compact. L'aperçu se
place au-dessus des pistes en portrait et à côté en paysage. Les proportions compactes sont
mémorisées séparément dans `projectEditorLayout` (`videoPreviewHeightPercent` et
`videoPreviewWidthPercent`). Elles ne changent ni les dimensions du projet ni le réglage desktop. Le
redimensionnement de l'aperçu recalcule son échelle sans recréer le lecteur.

- `display.touchControls` active les commandes tactiles en mode compact ou avec un pointeur peu
  précis disponible (`any-pointer`), y compris sur un ordinateur hybride. `display.compact` est la
  seule décision de disposition, alignée sur `lg` (64 rem). `display.mode` en expose le nom. Une
  tablette large garde ses panneaux et ses commandes tactiles. Les capacités natives restent dans
  `platform/capabilities.ts`. Le sélecteur de fichiers accepte plusieurs médias. Sur Android le
  partage remplace l'ouverture du dossier. Le téléchargement YouTube et la récupération via yt-dlp
  restent réservés au desktop. Les fichiers locaux peuvent être importés sur Android.
- `editor/timeline/timelineGeometry.ts` convertit les millisecondes en pixels CSS et calcule les
  plages de visibilité. La largeur utile vient du conteneur. Les clips sont virtualisés avec une
  marge glissante et les vignettes suivent la zone affichée. La répartition des clips en lignes ne
  dépend pas du défilement.
- `editor/timeline/transitionPlan.ts` projette les coupes, `editor/timeline/timelineTransitions.ts`
  modifie la piste et `components/projectEditor/timeline/timelineTransitions.svelte.ts` suit les
  interactions de la vue. Les calculs communs à l'aperçu et à l'export restent dans la projection.
- `timelineActions.ts` porte les commandes utilisées par `timelineShortcuts.ts` et
  `TimelineToolbar.svelte`. Les pistes et clips gardent les règles métier. Le presse-papiers passe
  par `timelineAssetClipboard.svelte.ts`. Le déplacement et les poignées partagent
  `timelineDrag.ts`, qui suit un pointeur et ferme la transaction d'historique à la fin ou à
  l'interruption du geste. L'ajout simultané des flux audio et vidéo s'annule en une fois.
- `services/subtitles/SubtitleActions.ts` relie la timeline, les raccourcis et les éditeurs aux
  mêmes opérations de coupe, suppression, ajout de préréglages et réglage des bornes. La coupe au
  curseur du lecteur est exacte. Celle de la timeline préfère une limite de mot si possible, sauf
  demande de coupe exacte. Une suppression groupée s'annule en une fois.
- `SubtitleTrack.resizeBoundary` recale le voisin à 1 ms et met à jour les temps mot à mot des deux
  clips. Le déplacement au curseur exige plus de 50 ms pour le segment modifié, le glissement au
  moins 100 ms de chaque côté. En dehors de la piste, seules les extensions du début du premier clip
  ou de la fin du dernier sont possibles. Un trou interne reste intact. L'édition manuelle WBW cible
  le mot actif. Le transfert entre deux segments du même verset conserve son propre calcul des
  bornes et ne se rabat jamais sur un déplacement ordinaire.
- `timelineGestures.ts` laisse défiler les pistes à un doigt et ancre le zoom au milieu des deux
  doigts. Un appui long ouvre le menu du clip. Toucher un média puis le glisser le déplace. Les
  poignées ajustent ses bornes. La règle permet de déplacer le curseur. Le panneau d'actions donne
  notamment accès à la coupe exacte et au transfert de mots. La sélection multiple s'applique aux
  médias du projet et aux sélections de styles.
- Dans l'aperçu, un toucher révèle les poignées du texte, le double toucher reprend l'action du
  double-clic et l'appui long ouvre les réglages. L'action `touchWordSelection.ts` s'attache au
  groupe de mots de chaque sélecteur de sous-titres ou de traduction. Elle suit les éléments
  `data-word-index` de ce groupe uniquement et laisse défiler le texte verticalement sans commencer
  une sélection.

## Éditeur de sous-titres

`SubtitlesEditor.svelte` conserve le sélecteur, la timeline, les réglages, la liste et le lecteur
pendant les changements de disposition. `display.touchControls` active les commandes tactiles. Le
séparateur règle `subtitlesWordsHeight` en portrait et `subtitlesWordsWidth` en paysage. Ces
préférences restent indépendantes des panneaux desktop. Le clavier utilise la hauteur visible de la
WebView pour les feuilles et les champs.

- En mode compact, la liste et l'aperçu s'ouvrent ensemble sur le segment du curseur. Le lecteur
  natif garde une surface mesurable derrière le sélecteur pour poursuivre la lecture audio. Lorsque
  le volet s'ouvre, le sélecteur devient invisible et inerte pour laisser apparaître la surface
  située derrière la WebView. Le bouton Retour referme le volet sans quitter l'édition.
- `CompactSubtitleControls.svelte` appelle les commandes de `WordsSelector.svelte` et
  `SubtitleActions.ts`. Un toucher étend la sélection au mot visé. Un second toucher sur ce mot fixe
  le début. On peut alors défiler et toucher la fin sur une autre ligne. Les actions supplémentaires
  proposent les signes d'arrêt et, sur un clip aligné, la coupe automatique au dernier mot
  sélectionné.
- La coupe exacte du lecteur prépare l'édition successive des deux parties d'un verset.
  `finishSubtitleEdit` consomme `pendingSplitEditNextId` une seule fois après validation des mots ou
  remplacement par un préréglage. `applySubtitlePreset` utilise une transaction d'historique pour ce
  remplacement. En mode mot à mot, le même bouton de validation cale la fin du mot actif et les
  commandes de bornes ciblent ce mot. Les vitesses de lecture ordinaire et mot à mot sont
  indépendantes.
- La saisie tactile du texte personnalisé précède la création du clip. Une annulation ne crée aucun
  clip. Le menu de la timeline permet de modifier le texte source partagé par ses plages de
  visibilité.
- `capabilities.localSegmentation` réserve les moteurs locaux au desktop, quelle que soit la taille
  de la fenêtre. Sur Android, l'assistant propose le service distant et l'import JSON par sélection
  de fichier ou collage. Une demande explicite de traitement local échoue avant tout envoi. Un
  ancien réglage local ne déclenche aucune installation.

## Traductions et mise en forme mot à mot

`TranslationsEditor` garde un espace de lecture et deux panneaux montés. Sous `lg`, la barre donne
accès aux éditions et filtres, à l'ajout, à la taille du texte et aux styles. Le volet des styles se
fixe à partir de `2xl`. La taille de lecture est locale à l'interface et n'affecte ni le projet ni
le rendu. Le lecteur audio reste mesurable sous le panneau de lecture pour ne pas déclencher l'arrêt
de `NativePreview`. `playFrom` envoie un saut explicite pour chaque écoute, même au même instant. La
carte attend la confirmation de lecture de cette révision avant de surveiller sa borne de fin. Un
ancien statut de pause ne doit pas annuler cette surveillance.

Les cartes conservent leurs clés lors de la pagination. Les mots arabes et traduits partagent
`touchWordSelection`. La saisie libre et la sélection des mots utilisent les mêmes transactions à la
souris et au doigt. L'option pour ignorer les projets QC1 reprend le filtre de récupération
Ctrl/Cmd.

## Éditeur de styles

Le mode étendu garde le panneau redimensionnable, la prévisualisation et la timeline. En mode
compact, l'aperçu reste en haut en portrait ou sur le côté en paysage. La préférence
`stylePreviewHeight` règle la part verticale sans modifier les proportions desktop. Les boutons
Style et Timeline partagent l'emplacement restant. Le panneau inactif reste monté, mesurable et
inerte afin de conserver la virtualisation, le curseur, le zoom, les sélections et les champs. Un
double appui sur une décoration révèle les réglages de la cible. Les commandes de sélection
remplacent Ctrl/Cmd+A au doigt.

Les cibles, catégories, dépendances et contrôles sont toujours générés depuis les
[mêmes définitions de style](style-json.md). Le défilement compact inclut la recherche et les
catégories afin de laisser l'espace nécessaire aux réglages avec le clavier. La liste de polices ne
force pas l'ouverture du clavier tactile. Une interruption du geste sur un curseur termine la
transaction d'historique en cours.

### Pipette et vignettes de styles

La pipette échantillonne un PNG sans perte. Sur ordinateur, `platform/styleCapture.ts` demande
`capture_screen_for_color_picker` pour le moniteur contenant la fenêtre. Sur Android,
`capture_android_preview` appelle `PixelCopy` sur la `SurfaceView` du projet.

La vignette communautaire suit le chemin des images exportées. L'ouverture du formulaire choisit le
milieu d'un sous-titre de récitation ou de discours. Régénérer change de sous-titre si possible.
Modifier les éléments inclus conserve le même sous-titre. `services/styles/renderPresetPreview.ts`
prépare les ressources sur une copie du projet, projette le segment contenant l'instant choisi et
filtre ses calques personnalisés. Le lecteur et les éléments de la WebView restent indépendants.

`render_preset_preview` utilise `render/export/offscreen.rs` pour composer et lire les mêmes pixels
RGBA que l'export PNG. Les dimensions du JPEG restent celles du projet, y compris si elles sont
impaires. Le moteur encode le JPEG en mémoire à la qualité 92 et renvoie ses octets par IPC. Aucune
sortie sur disque ni inscription dans la file d'export. Le formulaire ne transmet la vignette à la
communauté qu'à la demande explicite de publication.

Le formulaire sérialise les rendus et ignore les requêtes remplacées. Un rendu natif déjà envoyé
peut se terminer. Son résultat est écarté si la sélection, la session ou la révision a changé. La
fermeture révoque l'URL de l'image et annule les préparations en attente.

## Du projet aux pixels

Les deux entrées `nativeMedia(project, fps)` et `nativeCaptions(project, fps, range?, bounds?)`
consomment une révision explicite. La fenêtre `range` délimite la page de prévisualisation. `bounds`
sélectionne la plage de versets du montage indépendamment du découpage de cette page. L'aperçu
utilise le projet de la session et dépend du jeton de rafraîchissement dans `NativePreview.svelte`.
L'export recharge son propre fichier V4. Les deux utilisent les mêmes résolveurs de styles, le même
ordre de calques et les mêmes règles pour les transitions vidéo. Les commandes Tauri transportent
une description de la scène. Les types sérialisés dans `src-tauri/src/render/` font foi à la
réception. La [grille temporelle](../architecture-v4.md#temps-pistes-et-liens) est commune à la
navigation image par image, aux animations et à l'export. `fps` et `fpsDenominator` transportent le
numérateur et le dénominateur de la cadence, par exemple 30 000 et 1 001. Une requête à cadence
entière peut omettre le dénominateur. Les deux côtés calculent la date de chaque image depuis
l'origine en microsecondes. L'encodeur et le filtre de décodage FFmpeg reçoivent la même fraction.

1. Dans `src/lib/render/`, `nativeProject.ts` transforme la timeline en `ProjectMedia`. Les clips
   utilisent les **secondes** pour `start`, `end` et `offset`. Leur champ `track` indique la
   profondeur de composition, à partir de zéro pour le fond. Chaque occurrence conserve ses réglages
   de cadrage, d'incrustation et de fondu, ainsi que ses courbes en temps local. Les pistes masquées
   sont filtrées à la préparation de scène. Une transition est enregistrée sur sa piste avec la
   paire de clips, l'alignement, la durée, la courbe et les paramètres de l'effet.
   `editor/timeline/transitionPlan.ts` calcule sa plage à partir des réserves des sources, des
   limites des clips et des transitions voisines. Les bornes de montage et la durée du projet
   restent fixes. Le contrat natif transmet la plage vidéo et étend la lecture audio aux seuls
   échantillons utiles, en conservant les bornes d'origine pour les réglages de chaque clip.
2. `nativeCaptions.ts` et `nativeDecorations.ts` résolvent les cibles, surcharges, segments,
   traductions, WBW, éléments personnalisés et images clés en `Caption`, `Row` et `Run`. Leurs
   temps, les plages d'export et les durées des transitions sont en **millisecondes**. Chaque page
   prépare l'ordre des calques, la plage de versets et les positions visuelles des plans une seule
   fois. La mise en forme par mot passe par les indices de mots locaux, avec la même origine
   temporelle que les plages WBW. `nativeCss.ts` traduit les déclarations prises en charge sur les
   calques résolus et sert au diagnostic de l'éditeur. `size` désigne le repère logique des styles
   et `output` la résolution des images produites. Les clés discrètes délimitent les scènes. Les
   courbes numériques et RGBA sont limitées à la plage demandée avec les clés voisines nécessaires.
   Rust les échantillonne à l'instant de présentation ou d'export avant la mise en page et
   l'anticollision. La durée d'une interpolation ne détermine donc pas le nombre de scènes à
   transmettre. Les images placées au-dessus de l'overlay restent des médias vidéo et participent à
   l'ordre des calques.
3. `NativePreview.svelte` transmet la zone visible en pixels physiques (`devicePixelRatio`), puis
   les actions `view`, `load`, `paint`, `toggle`, `seek`, `status` et `stop` à `native_preview`.
   `paint` actualise les réglages visuels et les calques de l’aperçu avec les décodeurs actifs.
   L’interface attend la prise en charge par le lecteur avant de publier une nouvelle scène. Elle
   regroupe les changements rapides et diffère les rechargements dus au minutage. `mod.rs` gère le
   lecteur et `player.rs` pilote décodage, horloge audio, pause et position. Le retour d'état
   déplace le curseur. L'interface transparente conserve clics, sélection, poignées et grille. Le
   texte visible de la vidéo est rendu en Rust.
4. `media.rs` cherche les intervalles actifs dans chaque piste. `media/video.rs` décode leurs
   sources en RGBA via FFmpeg. Les coupes, boucles et transitions utilisent les mêmes intervalles
   pour l'aperçu et l'export. Pendant une transition, les deux médias sont décodés à leur position
   source réelle. `gpu.rs` et `shaders/media.wgsl` appliquent l'effet aux deux plans de la piste
   avant d'empiler les pistes en alpha prémultiplié. Le lecteur desktop et l'export partagent aussi
   l'enveloppe audio par échantillon. L'aperçu au survol projette la transition dans une scène
   temporaire. Il restitue la tête de lecture du projet à la sortie du survol. `shaders/scene.wgsl`
   applique les effets globaux à la composition. `fonts.rs`, `text.rs` et `shaders/text.wgsl`
   assurent le [rendu des textes](system-font-export.md). La prévisualisation présente la surface.
   L'[export](video-export.md) réutilise le dessin sur une texture hors écran, avec sa propre
   cadence et sa propre résolution.

## Géométrie de l'aperçu et interactions

Le lecteur conserve une seule géométrie. `render/text/paint.rs` prélève les rectangles des
primitives de la passe courante après ajustement des tailles, animation et anticollision.
`Gpu::present` les rend disponibles après `SurfaceTexture::present`. Un échec d'acquisition ou une
reconfiguration ne valide aucune nouvelle image. Cette frontière correspond à la remise à wgpu. Elle
ne mesure pas l'instant physique de balayage de l'écran. L'export appelle la même passe avec la
collecte désactivée.

La réponse `status` livre ensemble les informations suivantes.

- `presented` identifie la dernière commande de scène présentée (`load`, `seek` ou `paint`).
  `viewRevision` identifie la surface et son cadrage. Le montage est lié à l'instance du projet, y
  compris lors de la réouverture du même fichier.
- `presentation` avance pour chaque image présentée. `sampleUs` est le temps de son échantillon en
  microsecondes. L'horloge `time`, en secondes, continue d'alimenter le curseur.
- `geometryId` change avec la géométrie. Passer `knownGeometry` évite de transférer une seconde fois
  les mêmes boîtes. Une liste vide remplace toutes les cibles précédentes. Un champ `geometry`
  absent réutilise uniquement la version connue. Les accusés de commande ne portent aucune boîte.
- `geometry.width` et `height` définissent le repère logique. `layers` suit l'ordre de peinture.
  Chaque calque porte `id`, `opacity`, la matrice affine CSS `transform` et trois rectangles locaux
  (x, y, largeur, hauteur). `frame` est le cadre d'édition, `ink` l'enveloppe des primitives,
  `background` le fond indépendant éventuel. Le décalage vertical `collisionY` est déjà appliqué à
  la matrice. Une fusion garde une cible par édition. Le temps présenté retrouve le clip actif et la
  projection de scène conserve le choix des styles du groupe.

`helpers/previewGeometry.ts` utilise le rectangle physique arrondi et le découpage envoyés au
lecteur, avant le recalage local de la surface Android. Il inverse la matrice au pointeur et
regroupe les deux lignes du nom de sourate ou de récitateur pour le magnétisme. Le fond d'un
sous-titre passe sous les textes et au-dessus du bandeau. Les halos, espaces internes et trous
transparents peuvent appartenir à l'enveloppe. Les marges entièrement transparentes des images sont
exclues au décodage. Aucun pixel GPU n'est relu. Les plans vidéo restent hors de cette sélection.

Les commandes et le statut partagent la file de la vue. La lecture interroge le statut au plus
toutes les 28 ms, la pause stabilisée toutes les 120 ms. Un seul sondage est en vol. L'interface
peut donc observer un décalage en mouvement. Une révision en attente désactive temporairement les
cibles.

La surface de `VideoPreviewWorkspace.svelte` superpose directement `PreviewInteractions.svelte` au
rendu natif. Elle contient les aides de l'éditeur (grille, guides, modèle TikTok en portrait,
poignées et menus). Le diagnostic optionnel lit la même géométrie. Ces éléments ne participent
jamais à la scène, à l'export ni aux vignettes. Aucune copie HTML, même transparente, des textes ou
des décors n'est nécessaire. Une vue sans géométrie valide n'a pas de cibles.

Les noms de familles QPC et les correspondances de glyphes sont résolus sans installer de police
dans la WebView. Seuls les contrôles qui montrent du texte QPC, dont le sélecteur de polices et
l'éditeur de traductions de discours, demandent explicitement les pages à `loadEditorPages`. Les
polices importées restent disponibles pour l'interface.

`PreviewInteractions.svelte` saisit la trame présentée à l'appui. Une zone vide du cadre peut
déplacer un sous-titre si aucun contenu peint ne la recouvre. Les poignées suivent la matrice
native. Le redimensionnement inverse cette matrice tandis que le déplacement et les guides utilisent
les axes de la vidéo. `helpers/previewGesture.ts` conserve la sélection initiale et utilise
`sampleUs` pour la pause et les images clés. La première modification ouvre une transaction et,
pendant la lecture, envoie `pause-at`. La perte du pointeur, du focus ou de la session et la
destruction du composant annulent la transaction.

Pendant un déplacement de sous-titre, la position initiale inclut le décalage d'anticollision. La
vue transmet `preview-drag` au moteur pour maintenir les autres sous-titres en place. Rust signale
les conflits dans `collisions` et reprend le placement normal au relâchement. Cette information
temporaire reste hors du document et de l'export.

### Contrôle visuel en développement

Dans la console de la WebView de `npm run tauri dev`, avant d'ouvrir le projet, exécuter
`sessionStorage.setItem('qc.previewGeometry', '1')`. Fermer puis rouvrir l'aperçu si nécessaire. Le
SVG de diagnostic ignore le pointeur et reste extérieur au rendu des vignettes. Le cyan pointillé
montre le cadre d'édition, le vert l'emprise et l'orange le fond. Inspecter `[data-native-layer]` et
`data-collision-y` pour identifier les cibles. Désactiver avec
`sessionStorage.removeItem('qc.previewGeometry')` puis rouvrir l'aperçu.

Comparer à l'arrêt, en lecture, au survol d'une transition et après plusieurs sauts. Vérifier une
fusion avec deux éditions, un discours mixte, les effets WBW, les fonds seuls, une image
transparente, les orientations et le plein écran. Le cadre bleu des poignées doit suivre le cadre
cyan, y compris après rotation et décalage d'anticollision.

### Tests et mesures

Depuis `src-tauri`, exécuter séparément les tests optionnels suivants.

```sh
cargo test --lib preview_geometry_matches_export -- --ignored --nocapture
cargo test --lib preset_matches_png -- --ignored --nocapture
cargo test --release --lib geometry_cost -- --ignored --nocapture
cargo test --lib preview_ipc_cost -- --ignored --nocapture
```

Le premier requiert un adaptateur wgpu desktop. Il compare les primitives et uniformes des deux
chemins. Le deuxième mesure 20 000 collectes puis sérialisations sur des données synthétiques. Le
dernier lance WebView2 sous Windows, avec un profil temporaire et un vrai lecteur sans média
externe. Pour 2, 8 et 24 calques, il alterne un témoin limité à l'horloge, le statut inchangé et le
statut complet. Les tableaux indiquent, dans cet ordre, les tailles JSON réencodées en octets et les
couples médiane / 95e centile en millisecondes sur 200 mesures après 20 tours de chauffe. Le témoin
reprend le format historique. Ces mesures excluent le traitement Svelte.

### Retrait du rendu HTML de la prévisualisation (Windows)

Comparaison locale des interfaces de `9e3147c31` et `5393d83ae` sur un Core i7-13620H. Même instance
de Tauri et même moteur final pour les deux séries, compilé avec
`cargo build --release --offline --bin qurancaption`, client Vite de production servi sur la boucle
locale, WebView2 de 1024 × 768 et GPU Intel UHD en DirectX 12. Le client de mesure donne accès aux
modules du projet depuis Playwright. Le test utilise l'exécutable local hors installateur.

Les deux projets de test synthétiques durent 20 s et comprennent 40 clips de 500 ms, deux images
fixes avec un fondu de 1,2 s à 10 s, une rotation de −7°, deux images clés et deux éléments
personnalisés (texte et image). La récitation en 960 × 540 associe la police Hafs et une traduction
française. Le discours en 540 × 960 mêle français et arabe. Les clips répètent le même texte. La vue
Style garde la grille active. Les noms de sourate et de récitant sont désactivés dans cette série
pour isoler la couche Svelte du changement de centrage de ces libellés. Il n'y a ni décodage vidéo
continu ni audio dans ces projets.

Après échauffement, trois cycles par projet et par version sur batterie. L'ancienne interface passe
d'abord la récitation puis le discours. La nouvelle les passe en ordre inverse. Chaque cycle
enchaîne 5,5 s de lecture de 7 à 12,5 s, 20 demandes espacées de 35 ms (positions
`300 + (3509 × i) % 18500` en ms), 12 alternances de corps 115 et 100 à 3,4 s, puis 24 mouvements de
2 px suivis d'un `pointercancel`. Pour chaque changement de style, la mesure attend la prochaine
présentation avec un sondage IPC toutes les 5 ms. La mesure du geste va de la distribution de
l'événement synthétique au prochain rappel d'animation. Les coordonnées présentées par Rust servent
à contrôler le déplacement puis le retour à l'origine.

| Mesure                                  | Récitation avant | Récitation après | Discours avant | Discours après |
| --------------------------------------- | ---------------: | ---------------: | -------------: | -------------: |
| Descendants de la surface au repos      |               17 |                2 |             16 |              2 |
| Éléments de composition HTML            |                6 |                0 |              4 |              0 |
| CPU moyen en % d'un cœur                |            120,6 |            123,1 |          121,6 |          109,6 |
| Mémoire privée en Mio                   |            1 013 |              935 |          1 016 |            917 |
| Durée du scénario en s                  |             57,5 |             52,7 |           50,3 |           48,4 |
| Présentations par seconde               |            26,21 |            24,33 |          26,72 |          23,59 |
| Intervalle rAF au 95e centile en ms     |             52,7 |             18,7 |           31,7 |           20,6 |
| Dernière recherche en ms                |              784 |              406 |            899 |            789 |
| Style, médiane en ms                    |              452 |              500 |            180 |            200 |
| Geste, médiane en ms                    |             23,7 |              8,0 |           24,5 |            8,1 |
| Geste, 95e centile en ms                |              215 |              198 |            199 |            128 |
| Présentations pendant les 24 mouvements |                4 |                3 |              5 |              4 |

Médianes des trois cycles, sauf CPU et mémoire. Le débit compte les incréments de `presentation` du
moteur et la ligne rAF mesure les intervalles entre deux rappels de la WebView. Le délai de
recherche va de la dernière demande à la confirmation de `sampleUs`. La latence de style est une
estimation car le statut ne confirme pas individuellement la révision de chaque paramètre. Le CPU
additionne les secondes processeur de l'application et de ses six descendants WebView2, divisées par
la durée du scénario complet. 100 % équivaut à un cœur. Les octets privés sont relevés à la fin et
ne représentent pas un pic. Le cache GPU, les autres processus et l'ordonnancement influencent ces
mesures.

La WebView répond plus vite et occupe moins de mémoire dans cette série. La fréquence des
présentations natives baisse et la réponse aux styles ralentit. Le nombre de présentations pendant
le geste dépend aussi de sa durée puisque le script envoie un mouvement par rappel d'animation. Les
recherches rapides sont regroupées en une présentation. Leurs latences individuelles varient de 401
à 1 247 ms. Trois cycles sur batterie ne suffisent pas pour attribuer le ralentissement natif à une
cause précise. Une première série avec les deux moteurs respectifs et les décorations actives a
donné 29,4 puis 26,1 présentations/s en récitation et 29,4 puis 26,7 en discours.

La surface ne contient plus de réplique des calques. Aucune lecture de `Range.getClientRects` sous
cette surface n'a été comptée, y compris avant le changement sur ces contenus. Le gain lié à cette
API seule ne peut donc pas être chiffré. Le JavaScript de production, instrumentation incluse, passe
de 3 749 153 à 3 669 359 octets non compressés et les catalogues de styles de 78 340 à 65 520
octets.

Pour le contrôle visuel, chaque interface a aussi été testée avec son propre moteur et les
décorations actives. Les deux PNG de référence à 10 s et les deux JPEG produits avec les deux
éléments personnalisés sélectionnés ont été comparés par SHA-256, format par format, entre les deux
révisions. La coupe tombe à opacité nulle pour les sous-titres. Pour vérifier le texte visible, la
série à moteur constant ajoute les PNG à 9,75 et 10,25 s et un JPEG à 9,75 s. Les mesures de
vignette incluent la copie du projet, la préparation, le rendu et la récupération du JPEG. Les
médianes de cinq générations à 10 s passent de 3,37 à 3,52 s pour la récitation et de 3,26 à 4,06 s
pour le discours. Ces mesures sur deux sessions Windows distinctes ne permettent pas d'attribuer
l'écart à la migration. Avant de mettre en cache un périphérique GPU, mesurer séparément la
préparation des ressources, la création de la scène, le rendu et l'encodage JPEG.

Lors d'un glissement de la traduction depuis la zone vide du cadre, la position logique Y passe de
745,5 à 876 et revient à 745,5 après annulation, à 3,4 s. Sur batterie, contrôler le retour à
l'origine sur une nouvelle présentation. Le premier sondage à 300 ms peut encore voir l'ancienne
géométrie. Un essai dédié de `pointercancel` sur l'arabe a confirmé le retour à Y = 430 après
environ 341 ms. Les deux exports H.264 du segment 9,2 à 10,8 s ont produit chacun 48 images.

Les ressources et les compositions de contrôle sont locales. Refaire le test sur les matériels
cibles avant toute extrapolation à un montage vidéo long ou à un téléphone.

## Adaptations par système

- **Windows** — `prepare` configure la transparence et la fenêtre native derrière WebView2. wgpu
  essaie DX12 puis Vulkan. `platform.rs` lance FFmpeg/FFprobe et alimente une sortie Rodio commune
  avec les flux PCM des clips audio actifs.
- **macOS** — `macos.rs` insère une `NSView` sous WKWebView sur le thread AppKit. La surface Metal
  possède la vue jusqu'à sa destruction. Préserver la transparence de Wry (`macos-private-api` et
  `macOSPrivateApi`). Le décodage et l'audio suivent le chemin desktop.
- **Android** — `src-tauri/plugins/android-media/` relie `src/mobile.rs` à
  `android/src/main/java/com/qurancaption/androidmedia/AndroidMediaPlugin.kt`. Les callbacks
  `SurfaceHolder` transmettent la `Surface` par Binder au service privé `:preview`. Le moteur,
  Media3, les vignettes et les codecs de lecture s’exécutent dans ce processus. `render/service.rs`
  sépare les commandes du lecteur, les demandes de vignettes et les requêtes vers l’éditeur sur
  trois sockets locales. Les pixels restent dans les tampons Android. La perte du canal provoque une
  seule relance automatique de la scène au curseur courant. En cas de nouvel échec, le projet reste
  ouvert et propose une relance manuelle. Cette séparation ne protège pas la WebView d’un crash de
  son propre processus. `ANativeWindow` porte la surface Vulkan ou OpenGL ES. Le mode maximal réduit
  les effets et applique le dessin logiciel à la WebView. Les vignettes gardent les effets sur les
  pilotes compatibles et masquent toujours les pistes remplacées par un décor. Les modes de l’aperçu
  ne modifient pas l’export. Le
  [catalogue embarqué](../../src-tauri/gen/android/app/src/main/res/raw/android_compatibility.json)
  reprend les couples modèle ou nom de code et version Android identifiés dans les rapports V4.
  Vérifier les identifiants dans le
  [catalogue Google Play](https://storage.googleapis.com/play_public/supported_devices.csv) avant
  d’ajouter une règle. Sur Android 11+, `RenderLink` vérifie le processus et l’heure de l’arrêt
  avant de passer au niveau suivant sur un crash natif confirmé (statut 0, 6, 7 ou 11).
  `recoverPreview` couvre encore l’arrêt du processus principal pendant l’aperçu. Le lecteur détache
  la surface avant de recycler ses programmes et attend la fin du travail GPU avant de relâcher la
  fenêtre. La disparition du holder suspend la présentation tout en conservant le périphérique et
  les textures. Le rectangle est recalé sur la partie visible. `android/media.rs` pilote une session
  ExoPlayer par clip audio actif dans
  `src-tauri/gen/android/app/src/main/java/com/qurancaption/MainActivity.kt`. La première source de
  lecture fournit l'horloge. Les sources secondaires peuvent se recaler sur cette position après
  leur démarrage. FFmpegKit utilise des FIFO privés non bloquants. Ces flux partagent un exécuteur
  distinct des conversions ordinaires et sont limités à 24 sessions simultanées par processus. Les
  fichiers choisis via `content://` sont copiés dans le stockage privé du projet.

Le lecteur partage la pagination par tranches de 10 s et attend la révision `presented` avant
d'actualiser le curseur. Le registre conserve une entrée par fenêtre desktop et une seule pour
`main` sur Android. Après `qc-android-surface`, la commande `rebind` rattache la surface à la scène
existante, même à dimensions identiques. Le paysage est autorisé en plein écran pour les projets
horizontaux, comme dans l'application mobile de référence.

## Vérifier une même révision sans release

Sous Windows, ajouter `--target x86_64-pc-windows-msvc` à la commande desktop ci-dessous pour isoler
la sortie quand une session de développement verrouille l'exécutable.

Pour une validation locale, utiliser le même commit sur chaque machine et installer les dépendances
avec `npm ci`. Lancer la CLI Tauri depuis la racine pour qu'elle fournisse la plateforme lors de la
génération du frontend. Ne pas réutiliser un dossier `build/` desktop pour Android.

| Cible                  | Commande                                                             |
| ---------------------- | -------------------------------------------------------------------- |
| Windows ou macOS natif | `npm run tauri -- build --debug --no-bundle --ci`                    |
| Android depuis Windows | `npm run android:build -- --debug --apk --target aarch64 --ci`       |
| Android depuis Linux   | `npm run tauri -- android build --debug --apk --target aarch64 --ci` |

Pour les retouches Svelte et CSS depuis Windows, `npm run android:dev` lance Tauri avec Vite et
configure `adb reverse` sur le port 5173. Vérifier que le port est libre avant de démarrer la
session Android. Le serveur desktop peut déjà l'occuper avec ses propres alias de plateforme. Le
rechargement à chaud concerne l'interface. Après une modification Rust ou Kotlin, recompiler la
partie native. Utiliser l'APK autonome pour les essais sans serveur.

Android utilise Java 17, le SDK 36, `NDK_HOME` (27.2.12479018 sur le poste Xiaomi) et la cible Rust
`aarch64-linux-android`. Utiliser `com.qurancaption` sans suffixe sur Android et ordinateur pour
retrouver les dossiers historiques. Sur Android, la mise à jour nécessite une signature compatible
avec celle de la version installée. Conserver la V3 et ses données en cas de refus d’installation.

### Compatibilité Android

L’activité démarre hors ligne avec le catalogue embarqué et la dernière publication vérifiée. Elle
télécharge en arrière-plan au plus une fois par heure
`https://api.qurancaption.com/android/compatibility.json`. Le serveur répond 204 avant la première
publication. La signature SHA256withRSA couvre les octets UTF-8 de `payload`.
`CompatibilityRules.kt` vérifie la clé publique intégrée, le schéma, la taille et les bornes. Une
version supérieure prend effet au prochain lancement du processus principal. Deux échecs au
démarrage ou deux crashs confirmés du moteur déclenchent un retour local au catalogue précédent. Une
republication depuis **Device Compatibility** conserve une numérotation croissante.

La cohorte locale est un entier de 0 à 99. Une règle s’applique si son pourcentage est supérieur à
cet entier et si tous les critères correspondent. Les modèles sont exacts et les noms de GPU et
pilotes acceptent un fragment insensible à la casse. Le moteur mémorise les adaptateurs ouverts par
wgpu pour le lancement suivant, sans lancer de sonde graphique au démarrage. Toute mise à jour du
système invalide ces mesures. Les règles distantes se superposent au catalogue intégré par priorité
et identifiant croissants, champ par champ. Un même identifiant remplace la règle intégrée dans sa
cible. Une protection de pilote fatale intégrée reste prioritaire.

Dans les paramètres d’édition, **Automatique** suit le catalogue. Le choix explicite de
l’utilisateur est conservé séparément du mode de secours. Changer de préférence réinitialise ce
dernier. Les restrictions de pilote continuent de s’appliquer. La pression mémoire et thermique et
les temps de trame ajustent la cadence et la définition en lecture sans modifier le projet ou la
résolution exportée. La tentative de décodage matériel exige une règle explicite et une sonde
MediaCodec compatible. En cas d’échec, le décodeur logiciel reste disponible.

Le partage des statistiques de stabilité est activé par défaut, sauf si l’utilisateur l’a désactivé
dans **Paramètres → Télémétrie → Partager les statistiques de stabilité Android**. Les événements
sont envoyés en arrière-plan à l’API de Quran Caption avec le profil technique à chaque démarrage du
processus principal, au premier chargement de l’aperçu, à sa première erreur, au résultat d’un
export vidéo non annulé et lors d’une récupération réussie. Les envois échoués ne sont pas
conservés. L’application n’envoie ni projet, ni identifiant d’installation, ni numéro de cohorte
avec ces compteurs. Les rapports de plantage conservent leur propre consentement.

### Première validation sur Xiaomi 12, Android 15

Le 12 décembre 2026, l'APK isolé de `8d816cc8` a permis de choisir le français, d'importer deux
archives via le sélecteur Android, de lire et mettre en pause Al-Jumu'ah, de sauter de 10 s et de
vérifier une modification du premier plan, son annulation, son rétablissement et sa persistance
après réouverture. Android a signalé une piste AudioTrack active et non muette. Les deux projets
sont restés disponibles après mise à jour de l'APK.

Avec `3b21e3ae`, le plein écran utilise la prévisualisation intégrée sur Android. L'appel Tauri
`setFullscreen` est réservé aux plateformes disposant des contrôles de fenêtre. La page et les
commandes tiennent compte des marges `safe-area-inset-*` de la WebView. Le projet horizontal a
conservé le curseur à 15,054 s après rotation et retour, avec texte arabe et traduction française
visibles. Le projet vertical est resté à 13,85 s. Le téléphone était hors ligne. Les polices Bodoni
MT et Futura PT étaient absentes.

Le contrôle suivant a couvert la saisie dans le formulaire de création avec le clavier virtuel, le
retour Android et la fermeture des réglages par glissement. Le test Chromium du formulaire conserve
le nom et le format sélectionné en passant du bureau au portrait, au paysage puis au bureau. Les
deux projets ont été conservés jusqu'à l'APK de `fa458af0`.

Pour les changements suivants, privilégier les tests unitaires et Chromium à différentes dimensions.
Reprendre sur appareil uniquement les scénarios affectés par une modification des intégrations
natives, des gestes, du clavier ou des performances. Regrouper les changements avant de compiler.
Prévoir une passe complète à la fin de l'unification.

## Référence de projection des transitions (15 décembre 2026)

La scène commune à l'aperçu et à l'export lit les coupes dans `editor/timeline/transitionPlan.ts`.
La commande dans `editor/timeline/timelineTransitions.ts` garde la mutation et l'historique. Les
bornes des coupes sont recalculées une fois par piste pour chaque projection. Aucun cache ne survit
à un survol, à une édition ou à une annulation.

Depuis la racine, avec les dépendances npm installées, lancer dans PowerShell

```powershell
npm.cmd run verify
$env:QC_BENCH='1'
npm.cmd exec --offline -- vitest run --project server TimelineEdits -t 'profiles native'
Remove-Item Env:QC_BENCH
```

`TimelineEdits.spec.ts` compare les scènes de récitation et de discours avant et après sérialisation
et annulation. Les tests de légendes et d'aperçu nécessitent aussi Chromium. Le profil mesure
seulement `nativeMedia` sous Windows, Node 22.22.1, Vitest 3.2.4, Core i7-13620H. Même source vidéo,
clips de 1 s, fondu centré de 400 ms, trois échauffements puis vingt projections par cas. Valeurs en
ms, médiane et p95. La référence est le commit `697db066d`. Les charges concurrentes et le JIT font
varier les petites durées. Ces relevés ne mesurent ni le décodage ni le débit de rendu GPU.

| Clips | Transitions | Avant, passe courte | Avant, passe complète |         Après | Après, seconde passe |
| ----: | ----------: | ------------------: | --------------------: | ------------: | -------------------: |
|    10 |           0 |         0,34 / 0,50 |           0,48 / 0,81 |   0,40 / 0,84 |          0,48 / 0,76 |
|    10 |           1 |         0,15 / 0,28 |           0,17 / 0,59 |   0,16 / 0,27 |          0,23 / 0,75 |
|    10 |           9 |         0,68 / 0,74 |           0,50 / 0,63 |   0,27 / 0,54 |          0,52 / 0,66 |
|   100 |           0 |         0,97 / 2,04 |           2,00 / 2,92 |   2,04 / 2,36 |          2,16 / 2,67 |
|   100 |          10 |         1,99 / 2,72 |           3,96 / 4,95 |   1,43 / 2,42 |          2,29 / 3,14 |
|   100 |          99 |       42,32 / 61,66 |         48,62 / 63,07 |   4,54 / 5,69 |          3,48 / 5,28 |
| 1 000 |           0 |       10,43 / 17,47 |         13,09 / 20,47 | 10,61 / 15,59 |        17,54 / 21,97 |
| 1 000 |         100 |     386,34 / 578,60 |       397,08 / 537,37 | 13,22 / 21,79 |        17,32 / 27,92 |
| 1 000 |         999 |        indisponible | 36 010,86 / 50 296,99 | 19,85 / 33,32 |        42,76 / 51,88 |

La passe courte exclut le dernier cas. La passe complète de référence a imprimé les neuf résultats,
puis Vitest a signalé un dépassement du délai (882 s pour 600 s autorisées). Pour reproduire cette
passe sur la révision de référence, augmenter localement le délai du test. Les deux passes après
optimisation ont abouti dans le délai. Le gain est net sur les pistes denses. Sans transition, la
planification quitte immédiatement et les mesures ne démontrent aucun gain. À 100 clips sans
transition, les deux passes sont environ 1 ms plus lentes que la passe courte et proches de la passe
complète. Refaire une comparaison à charge contrôlée avant de conclure sur ce cas.

## Limites

Les traductions partagent les limites de leur segment source. Le décodage et le transfert des pixels
à l'encodeur utilisent encore la mémoire CPU. Le moteur ferme les décodeurs vidéo qui ne sont plus
actifs. Sur Android, le plafond estimé des trames et textures du décodeur tient compte de la RAM et
du catalogue, jusqu’à 384 Mio. Sous ce seuil, l’export fonctionne sans image d’avance pour conserver
la définition des sources. Le plafond reste de 1 Gio sur ordinateur. Une limite de ressources
signalée par le rendu interrompt la prévisualisation ou l'export et consigne le motif précis dans le
journal natif. L'interface dépend du WebView de chaque système. Vérifier les gros projets, la
mémoire et la reprise après interruption sur matériel réel. Linux ne dispose pas des commandes
natives V4 dans `src-tauri/src/lib.rs` et `src-tauri/src/app/invoke.rs`.

Pour retrouver le comportement historique des composants Svelte de V3, consulter
`git show 57963379:documentations/rendering.md`. Les validations déjà effectuées et les diagnostics
des appareils sont regroupés dans [Export et vérifications](video-export.md).

## Animations de texte sur ordinateur

La procédure d’extension du [catalogue](style-json.md#ajouter-une-variante) décrit les indices, les
traductions, les commandes et les vignettes. Un projet conserve une seule définition globale par
cible et famille, puis les exceptions locales. Une page de prévisualisation ou un export transporte
les valeurs résolues dans ses calques. À la préparation de l’atlas, les définitions JSON identiques
sont décodées une fois et partagées par référence. La table de déduplication est libérée à la fin de
cette préparation. Le moteur n’ajoute aucune image clé au projet.

### Horloges et ordre des opérations

1. `nativeCaptions.ts` conserve les plages des clips et des groupes fusionnés, indépendamment des
   coupes techniques de la scène. `ayahRanges` regroupe les segments successifs d’une même référence
   dont l’indice de premier mot augmente. Un retour en arrière ou une reprise au même mot ouvre une
   nouvelle occurrence. Le fond graphique du verset accepte les mouvements de bloc. Un décor
   permanent utilise l’étendue du montage.
2. À l’instant demandé, `Atlas::at` sélectionne le plan. Les courbes manuelles déterminent les
   valeurs de style, la mise en page, la taille et la transformation de base. Le moteur compose et
   ajuste les glyphes, puis calcule les décalages d’anticollision sur la position de repos. Les
   paramètres temporels ne font pas partie de la signature de mise en page.
3. `text/timing.rs` utilise le temps absolu en millisecondes. L’entrée se mesure depuis le début et
   la sortie depuis la fin. Quand les deux intervalles partagent les mêmes bornes, durées et délais
   sont réduits proportionnellement si leur somme dépasse le temps disponible. Les boucles divisent
   la durée en cycles. Zéro répétition indique une période fixe répétée jusqu’à la fin. Le mode
   aller-retour effectue un aller et un retour par cycle.
4. Le mode mot utilise les temps et correspondances WBW du projet. Sans repères, la définition reste
   enregistrée et le rendu ignore cette animation. La progression se fige pendant les pauses. Une
   révélation traduite conserve le premier alignement de chaque unité.
5. `text/motion.rs` et `text/paint.rs` appliquent les transformations du bloc, des lignes puis des
   groupes de mots dans leurs repères locaux. Les effets utilisent les masques de glyphes existants.
   `shaders/text.wgsl` assure les révélations et les tracés dans la passe instanciée. Un fondu de
   bloc remplace la rampe du côté concerné dans `State::text_fade`. L’autre côté conserve son
   réglage. Les fondus des textes libres gardent les rampes de `ClipFades`.
6. Le survol transmet une surcharge à la seule prévisualisation. La marque `preview-motion`
   déclenche une horloge locale de démonstration. À l’arrêt, le lecteur présente les changements à
   environ 30 Hz sans avancer la tête de lecture ni redécoder la vidéo. Un export reçoit uniquement
   les valeurs du document et échantillonne à la cadence de sortie.

La mini-timeline de l’inspecteur prend le premier clip sélectionné comme référence. Une poignée
convertit la plage en durée fixe et valide les deux extrémités en une commande au relâchement. Les
intervalles pilotés par des repères de mots se modifient dans les éditeurs d’alignement.

### Mesures reproductibles

Depuis la racine, sur Windows avec FFmpeg et un adaptateur wgpu, exécuter les contrôles de rendu sur
un seul thread de test.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --lib -- --ignored --nocapture --test-threads=1 animation_ preview_geometry_matches_export preset_matches_png inspector_export
```

Le test `animation_projection_cost` prépare 1 000 plans de trois secondes à 1 920 × 1 080, avec
trois pistes de douze unités, puis mesure la construction des primitives d’une image par plan. La
médiane des trois passes après échauffement exclut le décodage, la préparation de la scène, la
rastérisation GPU et l’encodage. Relevé Windows, Intel UHD, DirectX 12, compilation de débogage.

| Scène                          | Avant, µs/image | Après, µs/image |
| ------------------------------ | --------------: | --------------: |
| Texte                          |          255,57 |          189,34 |
| Fond de ligne, contour, lueur  |          316,29 |          247,41 |
| Mêmes effets et six animations |               — |          262,53 |

Sur cette exécution, les six animations ajoutent environ 15 µs par image à la scène avec effets. La
charge concurrente fait fortement varier les mesures entre exécutions. Elles ne garantissent aucun
gain de débit à l’export. Le contrôle `animation_catalogue_pixels` compare cinq instants pour chaque
variante, soit 760 images à 320 × 180. Les moyennes par famille avec relecture GPU allaient de 2,32
à 3,99 ms par image sur ce passage. Le contour, l’ombre et la bordure ont été les plus coûteux. Le
test détecte une animation figée et complète la comparaison des primitives d’aperçu et d’export,
sans remplacer la vérification visuelle des polices et des effets.
