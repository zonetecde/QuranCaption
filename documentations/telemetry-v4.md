# Télémétrie de Quran Caption V4

## Contrat et inventaire

Le [catalogue exécutable](../src/lib/services/app/analyticsCatalogue.ts) définit, pour chaque nom,
les champs autorisés, valeurs, formats et bornes du schéma 4. Les compteurs sont des quantités, les
dimensions vidéo des pixels, les durées des millisecondes sauf video_duration_seconds, les FPS des
images par seconde. Une valeur absente reste inconnue. Les champs rejetés ne passent pas dans la
file réseau. La génération du produit (app_generation = 4) est indépendante de la version
applicative (app_version) et du schéma (analytics_schema_version). Le booléen preset indique un
preset local actif au départ de la vidéo, sans identifiant. Une même instance d’erreur relayée par
plusieurs gestionnaires compte une seule fois dans le bilan.

| Avant (schéma 3 et appels historiques)                                                  | Émission du schéma 4                                                                                                                                                                                                           | Lecture                                                                                         |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| app_opened, app_installed, préférences V4                                               | Ouverture principale, initialisation, launch_classified à la détection. Nouvelle installation probable si première initialisation, scan vide sans refus et bibliothèque vide. Un retour connu peut précéder la classification. | Acquisition et activité                                                                         |
| Installation des ressources non ventilée, transfert peu documenté                       | resources_finished par tentative de paquet ou préparation initiale (startup), migration_completed par bilan, projets séparés des incidents                                                                                     | Acquisition et migration                                                                        |
| app*update*\* à chaque interaction                                                      | detected une fois par version cible, started, failed et app_updated à l’observation. Play indique une redirection. Les impressions, reports et clics ne sont plus émis.                                                        | Versions et Releases                                                                            |
| Création, import, duplication, ouverture                                                | project_created, project_imported après enregistrement individuel, project_duplicated, project_opened                                                                                                                          | Parcours et imports                                                                             |
| editor_section_viewed, media_imported, translation_added, style_preset_saved et applied | project_editing_session_completed regroupe six onglets visibles, médias, langues, éditions publiques, presets et décisions explicites Dotty                                                                                    | Temps visible avec inactivité, fonctionnalités et IA                                            |
| AI started, finished et used                                                            | ai_translation_finished, ai_bold_finished, ai_wbw_translation_finished, ai_segmentation_finished par opération, avec issue et quantités disponibles                                                                            | Résultats IA                                                                                    |
| Départ et fin vidéo                                                                     | video_export_started, puis au plus une issue video_exported, video_export_failed ou video_export_canceled par tentative. Relancer crée une tentative. Les options observées sont attachées au rendu.                           | Santé des exports et présence des fonctionnalités                                               |
| batch et autres sorties                                                                 | batch_created et batch_stage_completed par étape, images_exported par série, subtitles_exported, ytb_chapters_exported, project_data_exported et youtube_upload_finished aux points de résultat disponibles                    | Sorties distinctes des vidéos                                                                   |
| Authentification, marque-pages, réflexions, erreurs brutes ou interactions secondaires  | quran_auth_finished, quran_bookmark_changed, reflection_finished sans visibilité, error agrégé à la sortie. Anciens appels hors catalogue ignorés, dont avis et promotion de soutien.                                          | Communauté, diagnostic. Les retours et la consommation Dotty sont lus directement côté serveur. |

Le fichier d’inventaire réel est livré séparément, sans identifiant individuel. Un appel déclaré ne
garantit ni son exécution ni sa réception. Avant diffusion, aucune volumétrie V4 schéma 4 n’est
extrapolée à partir des schémas antérieurs.

Pour `resources_finished` et les diagnostics associés, `resource_pack` distingue les trois packs
QPC, la calligraphie, les riwayat, le mot à mot et la catégorie générique `translation`.
`resource_step` précise l’opération, `diagnostic_code`, `http_status` et `os_code` sa cause. En cas
d’échec, `provider` identifie le catalogue (`qc`, `enc`, `packs`). Le bilan indique le numéro de
tentative côté application et les derniers nombres d’octets connus. La lecture, le décodage,
l’aperçu et la suppression peuvent aussi produire un diagnostic. Aucune URL, aucun chemin, texte ni
identifiant d’édition ne sont transmis. Le bilan `startup` résume le démarrage et ne représente pas
une tentative supplémentaire de téléchargement.

## Diagnostics d’erreur

Pour regrouper les erreurs dans un tableau de bord PostHog, appliquer le filtre de propriété
d’événement `is_error = true`. La propriété `error_kind` distingue quatre catégories.

| Valeur       | Utilisation                                                                      |
| ------------ | -------------------------------------------------------------------------------- |
| `failure`    | Échecs finaux, y compris les événements dont le nom se termine par `_failed`.    |
| `partial`    | Résultats partiels avec incident, dont les lots avec au moins un échec.          |
| `diagnostic` | Symptômes techniques, y compris ceux suivis d’une reprise.                       |
| `summary`    | Bilan à la fermeture. Utiliser la somme de `error_count` pour ce seul événement. |

Pour compter les opérations en échec, sélectionner `failure` et, si souhaité, `partial`. Un
diagnostic et un bilan peuvent concerner un même incident. Ne pas additionner ces quatre catégories
pour compter des incidents uniques. Les lots seulement ignorés ou à revoir et les annulations
simples restent hors du filtre. Les propriétés sont recalculées à l’envoi à partir des champs
validés. Les événements déjà reçus dans PostHog conservent leur schéma d’origine.

Dans PostHog, filtrer sur `error_diagnostic`, puis regrouper par `operation`, `diagnostic_step` et
`diagnostic_code`. Comparer les versions et les plateformes. Pour une segmentation cloud, filtrer
sur `operation = segmentation` et `mode = cloud`. Le code `rate_limit` avec `http_status = 429`
signale une limitation de requêtes. Le code `invalid_response` à l’étape `validate` signale une
réponse reçue mais inutilisable, même si le serveur a répondu 200.

Lors d'un échec de segmentation automatique depuis l'éditeur, `ai_segmentation_finished` conserve
aussi l'étape, la cause classifiée, le fournisseur et les codes HTTP ou système disponibles. Une
erreur 502 du service donne par exemple `hugging_face`, `service_unavailable` et `502`. Compter les
traitements en échec sur cet événement, même lorsque le diagnostic associé a été dédupliqué. Les
détails copiables et la trace des étapes restent sur l'appareil.

Filtrer aussi `ai_segmentation_finished` sur `operation = segmentation` pour exclure le découpage
`subtitle_split`. Dans l’éditeur, `completed_count` compte les sous-titres appliqués, `failed_count`
les passages rejetés et `needs_review_count` les sous-titres à vérifier dans le brouillon. Une
application avec exclusions est classée `partial`. Ouvrir la vérification ne change pas le résultat.

À l’étape `import`, `syntax_error` signale un JSON illisible et `invalid_input` une structure
incompatible. Un `segment_error` à l’étape `response` indique que le moteur cloud a lui-même signalé
une erreur sur un passage. À l’étape `apply`, `invalid_word_reference` et `invalid_word_timing`
signalent des repères écartés. `invalid_segment_reference` et `invalid_segment_timing` signalent des
passages exclus. Une réponse vide donne `empty_response` et l’absence de sous-titres exploitables
après préparation donne `no_usable_clips`.

Un diagnostic décrit un incident qui peut être suivi d’une reprise. Quand `workflow_id` est présent,
le rapprocher du résultat final du même traitement. Les outils multimédias utilisent
`media_tools_detection_failed` et `media_tools_install_failed`. Sur Windows, `operation` vaut
`yt-dlp` ou `deno` pour ces outils et reste absent pour FFmpeg et FFprobe. `diagnostic_step`
distingue installation, réparation et mise à jour. La phase, l’étape native, le format, la version
de l’outil et la progression complètent les codes disponibles. Le bilan `error` compte séparément
les exceptions et rejets à la sortie.

La classification est locale. Selon le contexte, elle conserve le statut HTTP, le code système, le
mode IA, le fournisseur, le numéro de tentative, la durée ou la ligne et la colonne du script. Les
messages bruts, contenus des réponses, chemins, clés et piles d’appels brutes sont exclus. Une même
erreur relayée est dédupliquée. Par installation, la file accepte au plus dix diagnostics par minute
glissante et un seul par signature sur quinze minutes, redémarrages compris. Une autre position
vidéo ou un nouveau traitement ne crée pas une nouvelle signature. Le changement de version permet
de signaler à nouveau une erreur. Les diagnostics suivent les règles de télémétrie secondaire. Pour
compter les échecs vidéo, utiliser `video_export_failed`, qui conserve la cause classifiée et le
code système disponibles même si le diagnostic est dédupliqué. Ne pas additionner ces événements et
les diagnostics.

Pour les erreurs de l’interface, filtrer sur `operation = javascript`. Le champ `editor_tab` désigne
l’onglet actif si une session est ouverte. Même pour un code `unknown`, `exception_type` et
`technical_summary` peuvent préciser le problème. Le résumé conserve uniquement des mots techniques
de la première ligne et remplace les passages écartés par `...`. Il peut être absent. `call_sites`
contient au plus six positions, avec les noms des fichiers compilés de l’application quand ils sont
reconnaissables. Les positions absentes ou nulles sont omises. `burst_count` compte les occurrences
regroupées avant la première tentative d’envoi. Le quota et la déduplication restent actifs après
cet envoi. Le volume du tableau compte les événements reçus.

Pour une erreur de rendu, filtrer sur `operation` parmi `preview`, `video_export` et `image_export`.
Sur Android, filtrer les diagnostics de `video_export` par `diagnostic_code`. À la fin de chaque
tentative native (`attempt`), `encoder_stall` indique la plus longue attente continue d’écriture
vers FFmpeg d’au moins cinq secondes (`duration_ms`). `encoder_fallback` signale la décision de
réessayer en logiciel. `export_retry` donne la cause (`reason` parmi `timeout`, `broken_pipe`,
`codec`, `gpu`, `process_exit` et `encoder_reopen`) et la progression avant remise à zéro
(`progress_permille` divisé par dix pour obtenir le pourcentage). L’éditeur conserve le numéro de
tentative pendant les redémarrages. Les deux dernières causes utilisent l’étape `restart` sans
attribuer automatiquement la panne à l’encodeur matériel. Relier ces diagnostics au résultat final
par `workflow_id`. La déduplication et les quotas des diagnostics s’appliquent.

Pour les paniques Rust interceptées, regrouper par `diagnostic_code` (`rust_panic` ou
`index_out_of_bounds`), `source_module`, `source_line` et `source_column`. Selon les informations
disponibles, `timeline_ms` situe la trame dans le projet, `array_length` et `array_index` précisent
le dépassement. `gpu_backend`, `gpu_vendor` et `gpu_device` identifient le moteur graphique et les
codes matériels. Les nouveaux fichiers Rust conservent leur nom sans chemin personnel. Les préfixes
de modules connus, dont `wgpu/`, restent disponibles.

`renderer_mode` indique le mode demandé pour la tentative et `gpu_type` le type réellement utilisé.
`gpu_operation` et `gpu_reason` classent l’échec sans transmettre le message brut. Sous Windows,
`dxgi_removed_reason` contient le HRESULT hexadécimal si DirectX signale une perte du périphérique.
`warp_loaded` indique si le chargement explicite de WARP a réussi en rendu logiciel DirectX x64.
`display_vendor`, `display_device` et `display_driver` décrivent la carte de l’écran principal et la
version du pilote lorsqu’elles sont disponibles. Cette carte peut différer du périphérique de rendu.
`windows_build` et `remote_session` précisent le contexte Windows.

Le nom de la carte reste dans le résumé local. L’application conserve localement les dix derniers
diagnostics de rendu, même lorsque la télémétrie est désactivée. Elle les joint automatiquement à
`qc-settings.json` lors de l’envoi d’un signalement, sans les afficher dans le formulaire.

## Transport

Chaque installation peut tenter l’envoi de 100 événements sur 60 secondes glissantes, dont 10
diagnostics maximum. Chaque événement compte séparément, y compris lors des relances et des reprises
hors connexion. Le budget persiste au redémarrage. À saturation, la file reprend automatiquement dès
qu’une place se libère. Seul le choix explicite de l’utilisateur désactive durablement les envois.

[File locale](../src/lib/services/app/analyticsOutbox.ts) de 200 événements maximum sur sept jours,
envois par douze, reprise en ligne avec temporisation, UUID conservé à chaque essai. Les plus
anciens peuvent être perdus en cas de saturation. La désactivation locale purge les envois en
attente. L’identifiant d’installation est un UUID pseudonyme, indépendant de Dotty. Dimensions
communes limitées à l’application, sa version, sa langue, son environnement, la plateforme, le
système et le schéma. Pas de SDK de capture automatique, de profil, de géolocalisation demandée, de
contenu de projet ou de message d’erreur brut. Le serveur de transport voit nécessairement la
connexion réseau.

Une sauvegarde locale de session toutes les 15 secondes visibles, aux changements d’onglet et de
visibilité permet un bilan interrompu au redémarrage avec le même UUID. Les dernières secondes
peuvent manquer. Une absence de résultat ne prouve pas une erreur. Les fenêtres secondaires et les
environnements de développement ou de test ne doivent pas émettre. Le diagnostic CI explicite
utilise un identifiant test et reste dans le budget.

## Indicateurs et exploitation

- Périodes en jours inclusifs dans le fuseau du lecteur API, borne supérieure exclusive le
  lendemain. Comparaison de même longueur. Actifs et créateurs distincts sur toute la période. Le
  taux de créateurs parmi les actifs utilise l’intersection. Le parcours ordonné suit le premier
  lancement connu, le projet, le départ et le résultat. J1, J7 et J30 exigent un jour civil complet.
  La conversion à sept jours exige sept jours révolus.
- Une issue par installation et tentative, à la date de fin. Les départs et les issues ont chacun
  leur date. Fiabilité = succès / (succès + échecs). Performance = secondes de rendu par minute
  produite, puis médiane et P90 des valeurs positives. Les annulations restent séparées.
- Le total historique utilise les succès explicitement attribués à Quran Caption, y compris les
  anciens événements sans environnement. Repli sur UUID si aucun identifiant de tentative. Les
  doublons historiques à UUID différents et les tests anciens sans marqueur peuvent subsister. Les
  heures reposent sur les durées disponibles. Chaque nouvel export compte, y compris celui du même
  montage.
- Lectures à la demande dans l’admin, cache cinq minutes, actualisation après 30 secondes,
  mutualisation des demandes simultanées. Les mesures Dotty et les retours sont agrégés en UTC, sans
  jointure entre personnes. Le budget estime le rythme du mois civil UTC du projet entier, sans
  garantie sur la facture de l’organisation. POSTHOG_LIMIT et POSTHOG_TARGET règlent le plafond et
  la cible. Surveillance horaire avec Telegram configuré, seuils cumulés 60/80/90 % mémorisés après
  succès par cycle.
- Déployer les lecteurs API avant les émetteurs. Pour alléger une prochaine compilation, définir
  PUBLIC_ANALYTICS_SECONDARY=off dans son environnement. Les résultats IA, intégrations Quran,
  réflexions et erreurs secondaires ne seront plus mesurés. Les parcours et vidéos demeurent
  exhaustifs sous réserve du transport. Aucun changement à distance des clients installés.
- Retour arrière par réversion du commit client puis du lecteur si nécessaire. Conserver les données
  historiques et les tables additives. Les anciennes vues ne reconstruisent pas les six temps
  d’onglets à partir du nouveau bilan.

## Recette reproductible

Les tests AnalyticsService.spec.ts interceptent la file et le corps réseau, y compris le rejeu hors
ligne et le refus. Pour le parcours de référence, ouvrir un projet, alterner vingt fois Style et
Animations, terminer trois opérations (traduction, gras et mot à mot), puis fermer. Avec les
méthodes du service avant et après, on passe de 31 à 5 événements, ouverture incluse. Les files JSON
avant transport représentent environ 4,6 ko et 1,1 ko respectivement. Ce résultat ne mesure pas les
octets HTTP.

Le jeu de contrôle SQL utilise une installation, une ouverture et 100 départs à 23 h 59 UTC, 100
résultats à 00 h 03 le lendemain et une répétition du premier résultat. Chaque vidéo dure 120
secondes pour 30 secondes de rendu. Le lendemain doit montrer 100 vidéos, un créateur, zéro
ouverture, aucun départ et 15 secondes par minute pour la médiane et le P90. Ne jamais injecter ces
lignes dans la collecte.
