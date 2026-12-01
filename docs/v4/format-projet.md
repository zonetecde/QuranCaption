# Projet sur disque • contrat v1 proposé

Contrat de conception pour le socle manuel et les premières extensions de texte et d’effets. Les
sections distinguent les données requises pour le document vide à l’étape 05 des champs facultatifs
introduits aux jalons suivants. Avant d’ajouter une famille de capacités de parité non spécifiée ici
(lots, CSS historique, animation, Hifz), définir sa migration ; aucun champ opaque n’est censé en
assurer le rendu.

## Propriétaires des fichiers

```text
données privées de l’application/
  projects/<project-uuid>/
    project.json             manifeste courant
    project.previous.json    dernière génération validée
    project.pending          temporaire de remplacement
    project.lock             verrou d’écriture, non portable
    assets/                  sources immuables propres au projet
    fonts/                   fontes projet autorisées à la redistribution
  preferences.json           langue UI, raccourcis, périphérique, fournisseur préféré
  engines/<engineId>/<version>/<platform>/    auxiliaire et runtime installés
  models/<engineId>/<modelVersion>/           poids vérifiés, réutilisables
  libraries/                 corpus, graphies et éditions publiées versionnées
cache de l’application/<project-uuid>/        enveloppes, proxies, rasters régénérables
coffre du système/                            clés API et jetons par compte
destination choisie/                         fichiers publiés ; URI possible sur mobile
```

Les deux exports de projet transportent le même manifeste. Le mode choisi détermine si les fichiers
médias sont inclus (voir ci-dessous). Pour corpus/éditions externes, indiquer les versions requises
et les ressources manquantes avant export. Les modèles IA, réponses de jobs en cours, caches et clés
ne voyagent pas. Une transcription ou traduction acceptée devient donnée du projet et reste
consultable après suppression du modèle. L’index de l’accueil est dérivé. Les temporaires d’export
et de préparation de sources ont leurs propres noms par job. Le verrou et les deux générations
suivent la procédure de [sauvegarde](architecture.md#stockage-et-reprise).

## Vocabulaire JSON

JSON UTF-8. Objets sans clés dupliquées. Entiers exacts, finis, jusqu’à 2⁵³−1 sur disque ; int64
vérifié dans le moteur. UUID sous forme canonique avec tirets. Les tableaux préservent l’ordre. Dans
les tables ci-dessous, toute clé sans défaut est obligatoire ; absence optionnelle et valeur null
sont distinctes, null est refusé. Les propriétés additionnelles nécessitent une version de schéma
reconnue. Une version future se conserve intacte ; aucun enregistrement partiel après lecture
incompatible.

| Objet                    | Clés, types et défauts                                                                                                                                                                                                                                                                                   | Validation                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Racine                   | schemaVersion entier = 1, id UUID, revision entier ≥0, title chaîne non blanche, initialWorkflow enum recitation/captionVideo (défaut recitation à la lecture), canvas objet, assets/tracks/clips tableaux requis. styles, fonts et avLinks tableaux vides par défaut. sampleRateHz entier défaut 48000. | IDs des entités uniques dans le projet ; aucune référence à une ligne par sa position. Le parcours de création ne limite jamais le type de contenu. Fréquence acceptée en v1 : 48000.                                                                                                                                                                              |
| canvas                   | width,height entiers positifs ; fpsNum,fpsDen entiers positifs, fraction réduite ; background chaîne #RRGGBB défaut #000000.                                                                                                                                                                             | Valider taille/codec ensemble à l’export ; une dimension impaire ne justifie pas de rogner silencieusement le document.                                                                                                                                                                                                                                            |
| asset                    | id UUID, path chaîne relative sous assets/, sha256 64 chiffres hexadécimaux, streams tableau non vide.                                                                                                                                                                                                   | Refuser chemins absolus, traversée, liens sortants. Vérifier empreinte au relink. La source sert à plusieurs clips.                                                                                                                                                                                                                                                |
| stream                   | index entier ≥0 unique dans l’asset, kind audio/video/image, durationUs entier ≥0.                                                                                                                                                                                                                       | Durée positive pour média temporel ; zéro admis pour image fixe. La sonde reconstruit timebase/PTS originaux depuis la source vérifiée.                                                                                                                                                                                                                            |
| track                    | id UUID, kind audio/video/subtitle/overlay ; name chaîne facultative pour libellé personnalisé.                                                                                                                                                                                                          | Ordre du tableau = ordre de pistes ; couches visuelles composées dans l’ordre stocké, dernière visible au-dessus. À la création, placer la piste sous-titre au-dessus de la vidéo.                                                                                                                                                                                 |
| clip commun              | id, trackId UUID ; inUs,outUs entiers projet en µs ; styleId chaîne défaut builtin.default.                                                                                                                                                                                                              | 0 ≤ inUs < outUs, intervalle semi-ouvert. Piste existante. Sur une même piste subtitle, chevauchement refusé ; mixage autorisé sur audio. Aucune durée redondante.                                                                                                                                                                                                 |
| clip média (audio/vidéo) | assetId UUID, streamIndex entier ; sourceInUs entier défaut 0, speedNum/speedDen entiers défaut 1/1, loop bool défaut false ; effects tableau ordonné défaut [].                                                                                                                                         | Type de flux compatible (image admise sur vidéo), vitesse positive, source non dépassée à vitesse choisie sauf boucle ou image. En boucle utiliser la durée disponible après sourceInUs. Effets audio sur occurrence audio seulement.                                                                                                                              |
| avLinks[]                | {id UUID, audioClipId UUID, videoClipId UUID}. Relation entre deux occurrences. Absence de la collection = [].                                                                                                                                                                                           | Les deux clips existent, utilisent respectivement un flux audio et un flux vidéo du même asset sur des pistes compatibles. Un clip appartient à zéro ou une paire. Aucun lien déduit de l’assetId, des temps ou du nom. Interdire membre dupliqué, appartenance multiple et référence pendante.                                                                    |
| clip de sous-titres      | content objet discriminé, translations, words, runs tableaux vides par défaut. Même support de contenu pour une incrustation textuelle libre sur overlay.                                                                                                                                                | Aucune clé assetId ou streamIndex. Rattacher change content par commande et revalide les annotations dépendantes.                                                                                                                                                                                                                                                  |
| content libre            | kind = freeText, text chaîne Unicode non vide, language langue BCP 47, direction auto/ltr/rtl défaut auto.                                                                                                                                                                                               | Respecter graphèmes et ordre logique ; ne pas confondre offsets de stockage et glyphes.                                                                                                                                                                                                                                                                            |
| content canonique        | kind = quranFragment, reading et corpusVersion chaînes stables, surah,ayah entiers ≥1, firstWord,lastWord entiers ≥0 inclusifs.                                                                                                                                                                          | Vérifier aya pour cette lecture/version et plage non vide dans sa table de mots. Manque de corpus = non résolu avec diagnostic, aucune substitution en texte libre.                                                                                                                                                                                                |
| traduction               | kind = freeText avec text,language ; ou published avec edition,version,language chaînes, surah,ayah ≥1, firstUnit,lastUnit ≥0 inclusifs. direction auto/ltr/rtl défaut auto ; state draft/review/approved défaut draft ; runs et mappings défaut [].                                                     | Pour published vérifier l’édition et la correspondance avec le fragment dans sa lecture. Séparer édition et lecture source en cas de numérotation différente. Une seule entrée par couple édition/version ou langue libre sur le clip. Conserver le texte source publié intact.                                                                                    |
| mots, styles locaux      | words contient {unit,startUs,endUs} ; unit entier ≥0, bornes µs **relatives au début du clip**. runs contient {firstUnit,lastUnit,bold?,underline?,color?} ; booléens par défaut false, couleur facultative #RRGGBB. mappings contient {sourceUnit,firstUnit,lastUnit} entiers ≥0.                       | Indices logiques 0-based relatifs au contenu affiché ; unités de traduction publiée identifiées par la version de sa table, firstUnit/lastUnit de la traduction elle-même absolus sur l’aya publiée. Runs dans les limites, triés et non chevauchants ; au moins un attribut effectif. Mots ordonnés et contenus dans la durée. Mappings multiples par mot permis. |
| style, fonte             | styles contient {id,fontId,sizePx,color} ; id chaîne unique hors préfixe builtin., sizePx nombre >0, color #RRGGBB, fontId référence. fonts contient {id,path,sha256}, chemin sous fonts/.                                                                                                               | builtin.default fournit taille 48 px projet, blanc et face embarquée adaptée au script. fontId peut nommer une face builtin. ou une entrée fonts. Pour QPC, le résolveur choisit la face de page du corpus. Les dimensions de l’UI ne modifient pas les métriques du canevas.                                                                                      |
| effet                    | {id UUID,type chaîne,version entier positif,enabled bool défaut true,params objet}. Clés et unités spécifiques à type/version.                                                                                                                                                                           | Ordre visuel et ordre d’exécution identiques. Paramètre inconnu ou hors plage = erreur contextualisée au clip. Type inconnu préservé et signalé, effet actif non résolu bloque un rendu fidèle.                                                                                                                                                                    |

Contrat des paramètres v1 (nombres finis, bornes inclusives, défaut entre parenthèses) :
denoise.strengthDb 1–30 (12), noiseFloorDb −80 à −20 (−50) ; clarity.lowCutHz 40–200 (80),
presenceDb 0–6 (2) ; echo.delayMs 20–300 (70), amountPercent 5–40 (25) ; reverb.roomMs 15–120 (35),
amountPercent 5–30 (22). Le type/version fige la sémantique du filtre. Une modification incompatible
requiert une nouvelle version et un test de migration. La recette N4 compare ces paramètres au
comportement V3.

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

### Récitation, fond uni, plage de mots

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

La paire 110 relie explicitement les occurrences 104 (son) et 108 (image). Délier retire seulement
l’entrée 110 de avLinks. Les deux clips conservent leur assetId, leurs temps et leurs effets. Un
autre dépôt du même fichier crée deux nouveaux clips et une autre paire. Les heures de début peuvent
différer selon les PTS originaux des flux : le lien conserve leur décalage. Un ancien manifeste sans
avLinks se rouvre avec ses occurrences indépendantes. Le premier sous-titre finit à 3 s, l’āya
commence exactement au même instant. Son extrait traduit couvre les trois premières unités de
l’édition de fixture ; l’effet clarity est appliqué au son seul. Le mode captionVideo est conservé
après rattachement.

**Contrôle à la lecture.** Parser sans mutation → valider version et structure → résoudre IDs et
chemins → vérifier contraintes temporelles, unités et capacités → ouvrir avec diagnostics pour
sources externes indisponibles. Sauver uniquement un état valide. Recette pour les deux exemples :
aller-retour en conservant toutes les références et l’ordre des effets, supprimer un asset puis
tester le diagnostic, changer une plage à une borne invalide et vérifier le refus. Pour les données
effectivement introduites après l’étape 05, étendre les lecteurs en même temps que le schéma et les
fixtures. Les brouillons récupérables après redistribution des mots devront être conservés avant
d’activer cette commande (étape 32) selon la règle de révision ci-dessous.

**Révision d’un texte remplacé.** Une traduction peut porter `previous` (facultatif), copie du
dernier objet de traduction avant redistribution, sans champ previous imbriqué. Le texte approuvé
précédent reste consultable après réouverture ; restaurer ce brouillon applique une commande et
remet l’état à review pour le nouveau contexte. L’historique général des gestes reste propre à la
session.

## Échange du projet éditable

Proposition V4 pour PR05/P03 : un fichier ZIP identifié par l’extension proposée `.qcv4`, deux modes
explicites dans **Projet → Exporter le projet**. La référence V3 est D,
src/lib/components/projectEditor/tabs/export/ExportProjectData.svelte et
src/lib/classes/Exporter.ts#exportProjectData / #exportProjectPackage. Le MP4 de **Livrer → Vidéo
finale** utilise le moteur de rendu ; l’export de projet sérialise une révision du document et ses
références.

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

## Données de montage prévues après l’étape 05

Pour MT04, les pistes portent les booléens facultatifs locked (défaut false), muted (false, piste
audio) et visible (true, piste vidéo/overlay). Le verrou protège les mutations temporelles ; mute et
visibilité participent au snapshot de rendu. L’ordre visuel suit celui du tableau tracks. Pour MT08,
markers à la racine (défaut []) contient {id UUID, timeUs entier ≥0, name chaîne}. Les marques de
prélèvement du moniteur source et le choix d’aimantation sont des états de session/interface.

Pour MT09, visual sur le clip vidéo est facultatif. Paramètres numériques proposés : xPx/yPx
(déplacement depuis le centre du canevas, défaut 0), scale (>0, défaut 1), rotationDeg (défaut 0),
opacity [0,1] (1), brightness [-1,1] (0), contrast [0,2] (1). Pour MT10, transitions à la racine
(défaut []) contient {id UUID, leftClipId UUID, rightClipId UUID, kind, durationUs entier >0}. Kind
= dissolve sur piste vidéo ou audioCrossfade sur piste audio. Les deux clips sont adjacents sur la
même piste ; le raccord est la borne commune, la transition consomme des poignées source sur les
deux côtés. Réévaluer les réserves quand l’utilisateur rogne. Une suppression d’extrémité retire la
transition en même temps ; undo restaure les références. Un document utilisant ces champs exige un
lecteur qui les reconnaît, selon la règle de version du manifeste.
