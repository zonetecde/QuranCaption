# Projet sur disque • contrat v1 proposé

Le jalon 01 Socle enregistre le [manifeste minimal](#manifeste-minimal). Le jalon 02 Preuve média
ajoute les médias, les pistes, les liens A/V et le texte libre du premier MP4. Les jalons 03
Récitation et 04 Montage activent les formes de texte, de traduction, de montage et d’habillage
livrées. Pour chaque nouvelle famille persistée au-delà de celles décrites ici, définir ses données
et leur validation avant d’activer l’enregistrement.

## Propriétaires des fichiers

```text
données privées de l’application/
  projects/<project-uuid>/
    project.json             manifeste courant
    project.previous.json    génération validée précédant le manifeste courant
    project.pending          temporaire de remplacement
    project.lock             verrou d’écriture, non portable
    assets/                  sources immuables propres au projet
    fonts/                   fontes projet autorisées à la redistribution
  preferences.json              préférences de l’éditeur de sous-titres et jeton Hugging Face
  engines/<engineId>/<version>/<platform>/    auxiliaire et runtime installés
  models/<engineId>/<modelVersion>/           poids vérifiés, réutilisables
  libraries/                 corpus, graphies et éditions publiées versionnées
cache de l’application/<project-uuid>/        enveloppes, proxies, rasters régénérables
destination choisie/                         fichiers publiés ; URI possible sur mobile
```

Le manifeste conserve la réponse à la proposition de canevas (`canvasOfferAnswered`) et l’état de relecture de chaque clip signalé (`reviewed`). Pour un projet de récitation, `segmentationMode` mémorise l’onglet actif (`ai` à la création, `manual` après l’ajout des sous-titres par IA).

Les deux exports de projet transportent le même manifeste. Le mode choisi détermine si les fichiers
médias sont inclus (voir ci-dessous). Pour corpus/éditions externes, indiquer les versions requises
et les ressources manquantes avant export. Les modèles IA, réponses de jobs en cours, caches et clés
ne voyagent pas. Une transcription ou traduction acceptée devient donnée du projet et reste
consultable après suppression du modèle. L’index de l’accueil est dérivé. Les temporaires d’export
et de préparation de sources ont leurs propres noms par job. Le verrou et les deux générations
suivent la procédure de [sauvegarde](architecture.md#stockage-et-reprise).

Les données de récitation nécessaires au parcours hors ligne du jalon 03 font partie de
l’installation. Le manifeste de chaque ressource distribuée fournit son identifiant et sa version.
Le projet épingle la version du corpus dans le fragment et celle de l’édition dans la traduction. Le
résolveur associe les polices à la graphie correspondante. Des éditions ou lectures installées en
plus peuvent coexister avec les versions embarquées.

## Manifeste minimal

Le jalon 01 écrit et relit le profil ci-dessous dans le futur emplacement définitif. `revision`
commence à zéro. Le choix du parcours et de l’orientation se retrouve dans `initialWorkflow` et les
dimensions de `canvas`. La bibliothèque lit `projectStatus` pour afficher et filtrer les statuts.
Les valeurs sont `notSet` (par défaut), `toCaption`, `toTranslate`, `toReview`, `toExport` et
`exported`. Ce champ facultatif est distinct des états de revue des fragments. Les trois tableaux
vides donnent leur forme définitive aux collections.

```json
{
	"schemaVersion": 1,
	"id": "00000000-0000-4000-8000-000000000200",
	"revision": 0,
	"title": "Nouveau projet",
	"initialWorkflow": "captionVideo",
	"canvas": { "width": 720, "height": 1280, "fpsNum": 30, "fpsDen": 1 },
	"assets": [],
	"tracks": [],
	"clips": []
}
```

## Vocabulaire JSON

Un projet de récitation crée une piste de sous-titres nommée `Qur'an`. Le champ
`quranTrackId` enregistre son UUID et reste stable lors du renommage ou du déplacement de la piste.
Les fragments coraniques et les formules de récitation appartiennent exclusivement à cette piste.
Les autres pistes de sous-titres peuvent accueillir les traductions et les textes indépendants.

Le JSON est encodé en UTF-8. Les objets ont des clés uniques et les tableaux préservent l’ordre. Les
entiers sur disque sont exacts, avec une valeur absolue au plus égale à 2⁵³−1. Le moteur contrôle
les calculs en `int64`. Les UUID suivent la forme canonique avec tirets. Toute clé qui ne possède ni
défaut ni mention facultative dans les tables est obligatoire. Le lecteur refuse `null`.

**Compatibilité.** Les clés et variantes décrites ici appartiennent au contrat v1. Chaque jalon
active celles qu’il sait valider et préserver à la réouverture. Un lecteur intermédiaire qui ne
reconnaît pas une clé ou une variante signale la capacité requise, conserve le fichier intact et
refuse l’édition et le rendu. Les instances d’effets suivent la règle de préservation ci-dessous. Un
champ optionnel absent prend son défaut documenté. Après stabilisation, un ajout qui exige un
lecteur plus récent, une clé devenue obligatoire ou une interprétation différente incrémente
`schemaVersion`. Une version inconnue suit le même traitement en lecture seule. Les versions des
éditions, corpus, effets et paquets sont indépendantes de `schemaVersion`.

L’ouverture d’un ancien manifeste V4 ignore le champ `presetId` et laisse le fichier intact.

| Objet                    | Clés, types et défauts                                                                                                                                                                                                                                                                                                             | Validation                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Racine                   | `schemaVersion` entier = 1, `id` UUID, `revision` entier ≥ 0, `title` chaîne non blanche, `initialWorkflow` parmi `recitation` et `captionVideo` (défaut `recitation`), `canvas` objet, `assets`, `tracks`, `clips` tableaux requis. `styles`, `fonts`, `avLinks` tableaux vides par défaut. `sampleRateHz` entier (défaut 48000). | Les UUID d’entités sont uniques dans le projet. Les références utilisent les IDs. Le parcours de création détermine les outils visibles à l’ouverture. Fréquence acceptée en v1 de 48000 Hz.                                                                                                                                                                       |
| canvas                   | width,height entiers positifs ; fpsNum,fpsDen entiers positifs, fraction réduite ; background chaîne #RRGGBB défaut #000000.                                                                                                                                                                                                       | Valider taille/codec ensemble à l’export ; une dimension impaire ne justifie pas de rogner silencieusement le document.                                                                                                                                                                                                                                            |
| asset                    | id UUID, path chaîne relative sous assets/, sha256 64 chiffres hexadécimaux, streams tableau non vide.                                                                                                                                                                                                                             | Refuser chemins absolus, traversée, liens sortants. Vérifier empreinte au relink. La source sert à plusieurs clips.                                                                                                                                                                                                                                                |
| stream                   | `index` entier ≥ 0 unique dans l’asset, `kind` parmi `audio`, `video` et `image`, `durationUs` entier ≥ 0.                                                                                                                                                                                                                         | Durée positive pour l’audio ou la vidéo. Durée nulle pour une image fixe. La sonde reconstruit la base de temps et les PTS originaux depuis la source validée.                                                                                                                                                                                                     |
| track                    | `id` UUID, `kind` parmi `audio`, `video`, `subtitle` et `overlay`, `name` chaîne facultative.                                                                                                                                                                                                                                      | L’ordre du tableau détermine l’ordre des pistes. Les couches visuelles se composent dans cet ordre, dernière visible au-dessus. À la création, placer la piste sous-titre au-dessus de la vidéo.                                                                                                                                                                   |
| clip commun              | `id`, `trackId` UUID, `inUs`, `outUs` entiers projet en µs, `styleId` chaîne (défaut `builtin.default`) pour un clip textuel.                                                                                                                                                                                                      | `0 ≤ inUs < outUs`, intervalle semi-ouvert. Piste existante. Sur une même piste de sous-titres, chevauchement refusé. Le mixage autorise des occurrences audio simultanées.                                                                                                                                                                                        |
| clip média (audio/vidéo) | `assetId` UUID, `streamIndex` entier, `sourceInUs` entier ≥ 0 (défaut 0), `speedNum` et `speedDen` entiers positifs (défaut 1/1), `loop` booléen (défaut `false`). `effects` tableau ordonné (défaut `[]`) sur l’audio.                                                                                                            | Flux compatible avec la piste. L’audio va sur une piste audio, la vidéo ou l’image fixe sur une piste vidéo. Une plage temporelle sans boucle respecte la réserve source après application de la vitesse. Une boucle utilise une réserve positive après `sourceInUs`. Une image fixe utilise le même raster pendant l’intervalle du clip, avec `sourceInUs` nul.   |
| avLinks[] | Paire importée `{id, audioClipId, videoClipId}` ou groupe manuel `{id, clipIds}`. Absence de la collection = []. | Une paire importée relie deux flux compatibles du même asset. Un groupe manuel contient au moins deux clips média existants. Un clip appartient à un seul lien. Les doublons et références pendantes sont refusés. |
| clip de sous-titres      | `content` objet discriminé, `translations`, `words`, `runs` tableaux vides par défaut. Une incrustation textuelle libre sur piste overlay réutilise la forme `freeText`.                                                                                                                                                           | Une occurrence textuelle porte son contenu avec ses propres temps. Le rattachement remplace `content` et revalide les annotations dépendantes.                                                                                                                                                                                                                     |
| content libre            | kind = freeText, text chaîne Unicode non vide, language langue BCP 47, direction auto/ltr/rtl défaut auto.                                                                                                                                                                                                                         | Respecter graphèmes et ordre logique ; ne pas confondre offsets de stockage et glyphes.                                                                                                                                                                                                                                                                            |
| content canonique        | `kind = quranFragment`, `reading` et `corpusVersion` chaînes stables, `surah`, `ayah` entiers ≥ 1, `firstWord`, `lastWord` entiers ≥ 0 inclusifs.                                                                                                                                                                                  | Vérifier l’āya pour cette lecture/version et la plage dans sa table de mots. Si le corpus manque, garder la référence et signaler qu’elle reste à résoudre.                                                                                                                                                                                                        |
| content formule          | `kind = presetFormula`, `formulaId` chaîne stable, `formulaVersion` entier positif.                                                                                                                                                                                                                                                | La palette résout identifiant et version dans son catalogue. La formule garde sa propre identité et peut porter une traduction libre. Une formule introuvable produit un diagnostic sur le clip. Une pause est un intervalle sans clip.                                                                                                                                                                   |
| transcription structurée | `kind = structuredTranscript`, `blocks` tableau non vide de blocs ordonnés. Chaque bloc porte `kind = freeText` ou `kind = quotation` et un `text`, ou porte les champs de `quranFragment`. | Les blocs constituent un seul clip temporel. Les références coraniques gardent leur propre lecture, version et plage de mots. |
| traduction               | kind = freeText avec text,language ; ou published avec edition,version,language chaînes, surah,ayah ≥1, firstUnit,lastUnit ≥0 inclusifs. direction auto/ltr/rtl défaut auto ; state draft/review/approved défaut draft ; runs et mappings défaut [].                                                                               | Pour published vérifier l’édition et la correspondance avec le fragment dans sa lecture. Séparer édition et lecture source en cas de numérotation différente. Une seule entrée par couple édition/version ou langue libre sur le clip. Conserver le texte source publié intact.                                                                                    |
| mots, styles locaux      | words contient {unit,startUs,endUs} ; unit entier ≥0, bornes µs **relatives au début du clip**. runs contient {firstUnit,lastUnit,bold?,underline?,color?} ; booléens par défaut false, couleur facultative #RRGGBB. mappings contient {sourceUnit,firstUnit,lastUnit} entiers ≥0.                                                 | Indices logiques 0-based relatifs au contenu affiché ; unités de traduction publiée identifiées par la version de sa table, firstUnit/lastUnit de la traduction elle-même absolus sur l’aya publiée. Runs dans les limites, triés et non chevauchants ; au moins un attribut effectif. Mots ordonnés et contenus dans la durée. Mappings multiples par mot permis. |
| relecture IA | `confidence` est un score facultatif entre 0 et 1 inclus. `reviewIssue` vaut `lowConfidence`, `missingWords` ou `unexpectedPassage` si une relecture est nécessaire. | Valider le sous-titre retire le motif de relecture. Modifier sa référence retire le score de la reconnaissance initiale. |
| style, fonte             | styles contient {id,fontId,sizePx,color} ; id chaîne unique hors préfixe builtin., sizePx nombre >0, color #RRGGBB, fontId référence. fonts contient {id,path,sha256}, chemin sous fonts/.                                                                                                                                         | builtin.default fournit taille 48 px projet, blanc et face embarquée adaptée au script. fontId peut nommer une face builtin. ou une entrée fonts. Pour QPC, le résolveur choisit la face de page du corpus. Les dimensions de l’UI ne modifient pas les métriques du canevas.                                                                                      |
| effet                    | `{id, type, version, enabled, params}` avec `id` UUID, `type` chaîne, `version` entier positif, `enabled` booléen (défaut `true`), `params` objet. Clés et unités spécifiques à type/version.                                                                                                                                      | Ordre visuel et ordre d’exécution identiques. Paramètre inconnu ou hors plage pour un type reconnu produit une erreur contextualisée au clip. Une instance d’effet d’un type ou d’une version indisponible est préservée entière. Si l’effet est actif, le rendu des plages affectées reste bloqué jusqu’à résolution ou désactivation explicite.                  |

**Continuité visuelle.** Le manifeste peut porter `subtitleContinuity`, avec `arabic` et
`translations` pour les défauts de projet, et `byEdition` pour les exceptions par identifiant
d’édition. Chaque règle vaut `off`, `identical` ou `continuous`. Les défauts absents valent
`identical` et les éditions suivent le défaut de traduction. Les groupes automatiques sont calculés
à la composition. Les exceptions explicites d’affichage en groupe référencent les IDs des clips
contigus et leurs cibles. Le projet conserve les clips et les temps d’origine. Le début du prochain
sous-titre se conserve dans l’état de saisie par piste jusqu’à l’insertion. Les bornes Entrée/Sortie
de séquence servent à préparer le montage ou le rendu en cours de session.

**Médias et temps.** Une ressource seule au chutier est valide. Chaque dépôt crée ses propres
occurrences et reprend les indices des flux montés. Une photo utilise un flux `image`, une vidéo
muette un flux `video` et un enregistrement un flux `audio`. La sonde écarte les pièces jointes de
couverture des flux vidéo montables. `sourceInUs` est compté depuis le début présentable du flux
sélectionné. Pour une occurrence sans boucle, vérifier la réserve avec la fraction de vitesse et des
intermédiaires entiers élargis. Les deux valeurs de temps du clip sont des positions projet. Les
[règles du moteur](architecture.md#temps) fixent les arrondis et les jonctions.

**Formules et introductions.** Le catalogue initial de formules utilise les IDs `basmala`,
`istiadha`, `amin`, `takbir`, `tahmeed`, `tasleem` et `sadaqa` à la version 1. Le texte et sa
direction proviennent de la version indiquée. Une introduction audio insérée est représentée par ses
occurrences média ordinaires et les éventuels sous-titres associés.

Contrat des paramètres v1 (nombres finis, bornes inclusives, défaut entre parenthèses) :
denoise.strengthDb 1–30 (12), noiseFloorDb −80 à −20 (−50) ; clarity.lowCutHz 40–200 (80),
presenceDb 0–6 (2) ; echo.delayMs 20–300 (70), amountPercent 5–40 (25) ; reverb.roomMs 15–120 (35),
amountPercent 5–30 (22). Le type/version fige la sémantique du filtre. Une modification incompatible
requiert une nouvelle version et une validation de ses paramètres. La recette N4 compare ces
paramètres au comportement V3.

**Unités de texte.** Figer avant implémentation avancée une table de segmentation versionnée
(`unitVersion`, entier optionnel sur la racine, défaut 1). Pour le libre, conserver les plages
logiques de la tokenisation appliquée lorsque des annotations sont sauvegardées : `units` facultatif
sur content libre ou traduction libre, liste de paires [début,finExclusive] en scalaires Unicode
dans text ; requis dès que ce texte porte runs, mots alignés ou mappings. Segments croissants non
vides, sans couper de graphème. La tokenisation peut traiter ponctuation et CJK en unités
distinctes. Sur une édition publiée, utiliser la table de la version de l’édition. Aucune position
en pixels ni aucun indice UTF-16 ne franchit la frontière QML/document.

**Citations et provenance.** Sur FreeText, `citations` est une liste facultative (défaut [])
d’objets {firstUnit,lastUnit,attribution} ; bornes inclusives relatives à units obligatoire,
attribution chaîne éventuellement vide. Une citation peut rester sans auteur identifié. Sur une
traduction libre ou publiée, `origin` vaut manual par défaut, catalog ou assistant pour les autres
provenances ; `producer` est une chaîne facultative identifiant/version de modèle, sans clé ni
prompt. Une référence détectée mais non acceptée reste dans la session de revue. Un fragment accepté
vérifie le même contrat canonique que le rattachement manuel.

## Deux manifestes complets

Valeurs synthétiques, empreintes et éditions de fixture. Les exemples documentent des références
internes valides ; aucune donnée utilisateur n’est incluse. La recette associe aux identifiants de
fixture des ressources de test autorisées.

### Récitation, fond uni, formule, plage de mots et vide de piste

```json
{
	"schemaVersion": 1,
	"id": "00000000-0000-4000-8000-000000000000",
	"revision": 3,
	"title": "Récitation de démonstration",
	"initialWorkflow": "recitation",
	"canvas": { "width": 1280, "height": 720, "fpsNum": 30, "fpsDen": 1 },
	"assets": [
		{
			"id": "00000000-0000-4000-8000-000000000001",
			"path": "assets/00000000-0000-4000-8000-000000000001.m4a",
			"sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
			"streams": [{ "index": 0, "kind": "audio", "durationUs": 8000000 }]
		}
	],
	"tracks": [
		{ "id": "00000000-0000-4000-8000-000000000002", "kind": "audio" },
		{ "id": "00000000-0000-4000-8000-000000000003", "kind": "subtitle" }
	],
	"clips": [
		{
			"id": "00000000-0000-4000-8000-000000000004",
			"trackId": "00000000-0000-4000-8000-000000000002",
			"inUs": 0,
			"outUs": 8000000,
			"assetId": "00000000-0000-4000-8000-000000000001",
			"streamIndex": 0
		},
		{
			"id": "00000000-0000-4000-8000-000000000006",
			"trackId": "00000000-0000-4000-8000-000000000003",
			"inUs": 0,
			"outUs": 1000000,
			"content": { "kind": "presetFormula", "formulaId": "istiadha", "formulaVersion": 1 }
		},
		{
			"id": "00000000-0000-4000-8000-000000000005",
			"trackId": "00000000-0000-4000-8000-000000000003",
			"inUs": 1000000,
			"outUs": 6000000,
			"content": {
				"kind": "quranFragment",
				"reading": "hafs",
				"surah": 1,
				"ayah": 1,
				"firstWord": 0,
				"lastWord": 1,
				"corpusVersion": "fixture-corpus-1"
			}
		}
	]
}
```

Le fragment se termine à 6 s. De 6 à 8 s, la piste de sous-titres ne contient aucun clip.

### Vidéo parlée puis āya et extrait publié

```json
{
	"schemaVersion": 1,
	"id": "00000000-0000-4000-8000-000000000100",
	"revision": 3,
	"avLinks": [
		{
			"id": "00000000-0000-4000-8000-000000000110",
			"audioClipId": "00000000-0000-4000-8000-000000000104",
			"videoClipId": "00000000-0000-4000-8000-000000000108"
		}
	],
	"title": "Khutba de démonstration",
	"initialWorkflow": "captionVideo",
	"canvas": { "width": 1280, "height": 720, "fpsNum": 30, "fpsDen": 1 },
	"assets": [
		{
			"id": "00000000-0000-4000-8000-000000000101",
			"path": "assets/00000000-0000-4000-8000-000000000101.mp4",
			"sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
			"streams": [
				{ "index": 0, "kind": "video", "durationUs": 8000000 },
				{ "index": 1, "kind": "audio", "durationUs": 8000000 }
			]
		}
	],
	"tracks": [
		{ "id": "00000000-0000-4000-8000-000000000102", "kind": "audio" },
		{ "id": "00000000-0000-4000-8000-000000000107", "kind": "video" },
		{ "id": "00000000-0000-4000-8000-000000000103", "kind": "subtitle" }
	],
	"clips": [
		{
			"id": "00000000-0000-4000-8000-000000000104",
			"trackId": "00000000-0000-4000-8000-000000000102",
			"inUs": 0,
			"outUs": 8000000,
			"assetId": "00000000-0000-4000-8000-000000000101",
			"streamIndex": 1,
			"gain": 0.8,
			"effects": [
				{
					"id": "00000000-0000-4000-8000-000000000109",
					"type": "clarity",
					"version": 1,
					"params": { "lowCutHz": 80, "presenceDb": 2 }
				}
			]
		},
		{
			"id": "00000000-0000-4000-8000-000000000108",
			"trackId": "00000000-0000-4000-8000-000000000107",
			"inUs": 0,
			"outUs": 8000000,
			"assetId": "00000000-0000-4000-8000-000000000101",
			"streamIndex": 0
		},
		{
			"id": "00000000-0000-4000-8000-000000000106",
			"trackId": "00000000-0000-4000-8000-000000000103",
			"inUs": 0,
			"outUs": 3000000,
			"content": { "kind": "freeText", "text": "Nous reprenons la lecture.", "language": "fr" }
		},
		{
			"id": "00000000-0000-4000-8000-000000000105",
			"trackId": "00000000-0000-4000-8000-000000000103",
			"inUs": 3000000,
			"outUs": 6000000,
			"content": {
				"kind": "quranFragment",
				"reading": "hafs",
				"surah": 1,
				"ayah": 1,
				"firstWord": 0,
				"lastWord": 1,
				"corpusVersion": "fixture-corpus-1"
			},
			"translations": [
				{
					"kind": "published",
					"edition": "fixture-fr",
					"version": "1",
					"surah": 1,
					"ayah": 1,
					"firstUnit": 0,
					"lastUnit": 2,
					"language": "fr"
				}
			]
		}
	]
}
```

Un sous-titre peut porter `audioClipId`, l’identifiant d’un clip d’une piste audio du même projet.
La commande Bind lie les sous-titres libres d’une sélection à l’audio sélectionné, y compris si
d’autres sous-titres lui sont déjà liés.
La dissociation retire ce champ de tous les sous-titres de cette occurrence. La suppression de
l’audio retire aussi ses sous-titres liés. La duplication d’un groupe fait pointer le champ vers
l’occurrence audio copiée.

La liaison manuelle enregistre les occurrences sélectionnées dans `clipIds`. Elle peut réunir des
pistes et des médias distincts. Délier retire le groupe et conserve les occurrences. Le chargement
des paires existantes conserve leur représentation `audioClipId` / `videoClipId`.

La paire 110 relie explicitement les occurrences 104 (son) et 108 (image). Délier retire seulement
l’entrée 110 de avLinks. Les deux clips conservent leur assetId, leurs temps et leurs effets. Un
autre dépôt du même fichier crée deux nouveaux clips et une autre paire. Les heures de début peuvent
différer selon les PTS originaux des flux. Le lien conserve leur décalage. Un manifeste sans avLinks
se rouvre avec ses occurrences indépendantes. Le premier sous-titre finit à 3 s, l’āya commence
exactement au même instant. Son extrait traduit couvre les trois premières unités de l’édition de
fixture. L’effet `clarity` et le gain de 80 % s’appliquent au son seul. Le mode `captionVideo` est
conservé après rattachement. Pour V1b au jalon 02, garder le texte libre sur `[1000000,6000000)` µs
avec les pistes média et les réglages audio par défaut. Le projet s’ouvre et s’exporte avec le
fournisseur de corpus désactivé.

**Contrôle à la lecture.** Parser sans mutation → valider version et structure → résoudre IDs et
chemins → vérifier contraintes temporelles, unités et capacités → ouvrir avec diagnostics pour
sources externes indisponibles. Sauver uniquement un état valide. Pour les deux exemples de montage,
vérifier l’aller-retour avec les références et l’ordre des effets. Retirer un fichier média et
vérifier le diagnostic hors ligne. Retirer à la place son descripteur du manifeste ou donner à une
plage une borne invalide et vérifier le refus. À chaque jalon, étendre les lecteurs et les fixtures
avec les formes introduites. Avant d’activer la redistribution des mots en 03 Récitation, conserver
le brouillon récupérable selon la règle ci-dessous.

**Révision d’un texte remplacé.** Une traduction peut porter `previous` (facultatif), copie du
dernier objet de traduction avant redistribution, sans champ previous imbriqué. Le texte approuvé
précédent reste consultable après réouverture ; restaurer ce brouillon applique une commande et
remet l’état à review pour le nouveau contexte. L’historique général des gestes reste propre à la
session.

## Échange du projet éditable

Au jalon 06, les projets créés en V4 s’échangent dans un fichier ZIP d’extension `.qcv4` (PR05/P03).
**Projet → Exporter le projet** propose deux modes qui sérialisent une révision du document et ses
références. **Livrer → Vidéo finale** utilise le moteur de rendu pour produire le MP4.

| Entrée du conteneur | Projet sans médias                                                                                                               | Projet avec médias                                                                                                                                                                         |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| package.json        | packageVersion entier 1, mediaMode = references, sources tableau décrit ci-dessous.                                              | Même index, mediaMode = embedded.                                                                                                                                                          |
| project.json        | Manifeste complet : pistes, clips, flux, sourceInUs, avLinks, effets ordonnés, styles, sous-titres, éditions et réglages projet. | Même document à la même révision.                                                                                                                                                          |
| assets/             | Aucun fichier source. Conserver les descripteurs dans project.json, même pour les assets hors ligne.                             | Une copie intégrale par asset média référencé par le manifeste, y compris les ressources conservées au chutier, les fonds et les images. Plusieurs occurrences réutilisent la même entrée. |
| fonts/              | Fontes projet redistribuables référencées, avec la vérification d’empreinte du manifeste.                                        | Même règle. Avertir des ressources externes à installer.                                                                                                                                   |

Chaque entrée de sources contient `assetId` (UUID existant), `displayName` (nom de fichier) et, en
mode embedded, `entry` (chemin égal au path relatif validé de l’asset). En mode references,
`relativeHint` facultatif permet de chercher relativement au dossier choisi par l’utilisateur ; le
résolveur peut aussi retrouver la source privée par son SHA-256. Ne pas exporter un droit d’accès
Android, un jeton ni dépendre d’un chemin absolu de la machine d’origine. Un mode inconnu, une
entrée de source absente de l’index, un doublon ou un chemin sortant rendent le paquet invalide.

Les deux modes importent une copie sous un nouvel UUID de projet. La copie conserve les IDs internes
de pistes, médias et occurrences afin de préserver leurs liens.

**Import avec médias.** Décompresser en staging privé avec limites de taille, vérifier toutes les
empreintes et les flux, puis ouvrir une copie de projet en utilisant les fichiers embarqués, même si
les originaux existent ailleurs. Si une source est indisponible lors de l’export, proposer de la
relocaliser ou de choisir explicitement « Projet sans médias ». Un paquet embedded incomplet ou
corrompu ne devient jamais un import réussi.

**Import sans médias.** Chercher les candidats autorisés, vérifier empreinte et flux ; ouvrir quand
même si les fichiers manquent. Conserver les descripteurs, clips, liens et temps. Montrer les
occurrences hors ligne dans la timeline et une action « Relocaliser la source » depuis le chutier ou
le clip. Une sélection native fournit un chemin ou une URI ; vérifier la copie avant de la
promouvoir sous assets/. Le remplacement du localisateur de **cet assetId** suffit pour toutes ses
occurrences. Un mauvais fichier est refusé avec motif ; annuler conserve le montage hors ligne.
Empêcher le rendu final d’une plage qui a besoin d’une source manquante. Annuler un import ne
modifie aucun projet existant.

## Données de 04 Montage

Pour MT04, les pistes portent les booléens facultatifs `locked` (défaut `false`) et
`outputEnabled` (défaut `true`). Le verrou protège les mutations temporelles. `outputEnabled`
pilote la visibilité ou le son d’une piste dans le moniteur et dans les sorties. Les pistes
vidéo et de sous-titres les plus hautes ont priorité sur les pistes du même type.

Pour MT08, `markers` à la racine (défaut `[]`) contient `{id UUID, timeUs entier ≥0, name chaîne}`.
Les marques In et Out de la timeline, les marques de prélèvement du moniteur source et le choix
d’aimantation sont des états de session.

La bibliothèque visuelle enregistre ses filtres dans `mediaFilters` à la racine du projet.
Par défaut, `type` vaut `video`, `orientation` vaut `auto`, `duration` vaut `all` et
`resolution` vaut zéro. Auto suit le rapport largeur/hauteur du canevas. Une orientation
explicite, y compris `all`, reste active à la réouverture. Le seuil de résolution mesure
le côté court du média en pixels.

Un asset importé conserve sa copie privée et sa provenance dans `source` (fournisseur,
identifiant, lien, auteur et variante disponibles). Un asset photo porte `stillImage: true`
et un flux vidéo de cinq secondes pour la pose initiale. La durée d’une occurrence de photo
peut ensuite être prolongée. Les clés personnelles Pixabay et Pexels résident dans la section
`mediaSources` du fichier utilisateur `preferences.json`.

Pour TL11, `gain` est facultatif sur une occurrence audio et sur sa piste. Le nombre fini compris
entre 0 et 2 est un multiplicateur linéaire du signal, avec 1 par défaut, 0 pour le silence et 2
pour le doublement d’amplitude. Le gain du clip intervient après ses effets, celui de la piste après
sommation de ses clips et avant le mixage des pistes. `muted` coupe la piste en conservant ses
gains.

Pour MT09, visual sur le clip vidéo est facultatif. Paramètres numériques proposés : xPx/yPx
(déplacement depuis le centre du canevas, défaut 0), scale (>0, défaut 1), rotationDeg (défaut 0),
opacity [0,1] (1), brightness [-1,1] (0), contrast [0,2] (1). Pour MT10, transitions à la racine
(défaut []) contient {id UUID, leftClipId UUID, rightClipId UUID, kind, durationUs entier >0}. Kind
= dissolve sur piste vidéo ou audioCrossfade sur piste audio. Les deux clips sont adjacents sur la
même piste ; le raccord est la borne commune, la transition consomme des poignées source sur les
deux côtés. Réévaluer les réserves quand l’utilisateur rogne. Une suppression d’extrémité retire la
transition en même temps. L’annulation restaure les références. Le lecteur applique la règle de
compatibilité du manifeste à ces champs.
