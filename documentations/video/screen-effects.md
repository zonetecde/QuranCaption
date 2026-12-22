# Effets d’écran de Quran Caption V4

## Utilisation

Dans **Animations → Effets → Écran**, survoler une vignette pour voir l’effet dans le lecteur. L’œil
de la bibliothèque contrôle la prévisualisation au survol. Sur téléphone, maintenir le doigt sur une
vignette pour essayer l’effet jusqu’au relâchement, sans le sélectionner.

Un appui simple ajoute l’effet et ouvre ses réglages. Pour y revenir, toucher la vignette active. La
coche retire le calque. Ses réglages sont conservés jusqu’à la fermeture du projet et repris au
prochain clic sur la vignette. Pour créer une seconde instance, utiliser **Dupliquer** dans
l’inspecteur. Les favoris et les presets personnels restent locaux.

Dans **Presets**, survoler une vignette ou maintenir le doigt dessus pour essayer la combinaison.
Après confirmation, elle remplace les effets d’écran non verrouillés, même masqués. Les autres
calques restent en place. Une seule annulation rétablit les effets précédents.

L’ajout crée un calque au premier plan. La liste **Calques** affiche le premier plan en haut. Une
vitre placée entre deux pistes réfracte la piste inférieure. Une image, un logo ou un texte
au-dessus reste intact. Le bouton de comparaison écarte provisoirement les effets d’écran du
lecteur. Les commandes de visibilité et de verrouillage agissent sur les calques du projet.

L’effet couvre par défaut toute la durée du montage et n’en prolonge jamais la fin. Pour le limiter,
désactiver **Tout le projet**, puis ajouter les périodes souhaitées. Saisir les bornes ou reprendre
la position du curseur. Chaque période se déplace et se redimensionne sur la même piste. Les fondus
et les images clés d’intensité se répètent à chaque apparition. Les périodes qui se chevauchent
forment une seule apparition à la lecture et à l’export.

**Protéger les sous-titres** est le premier réglage de l’inspecteur, désactivé par défaut pour
chaque nouvel effet. Une fois la protection activée, sa force est de 100 % et sa marge de 55 px dans
le repère du projet. Ces deux valeurs se règlent dans les options avancées. Elle suit les primitives
animées des sous-titres déjà composés. Elle couvre l’arabe, les traductions et les sous-titres de
discours, y compris les citations rendues dans ces lignes. Elle ne s’étend pas aux logos ou aux
textes décoratifs. Pour privilégier la netteté d’un élément décoratif, placer cet élément au-dessus
de l’effet.

## Catalogue et réglages

Tous les effets disposent d’une intensité, d’une opacité, d’une vitesse de 0 à 3×, d’une graine de 0
à 9 999, des réglages temporels et d’une protection réglable en force et en marge. Les valeurs
spécifiques sont des contrôles normalisés de 0 à 100. Les modes Normal, Écran, Addition et Produit
concernent les effets de lumière et de particules. Les filtres qui transforment le fond ont leur
propre mélange avec la source.

| Code | Effet                      | Intensité | Réglages spécifiques et valeurs initiales                                                                                | Teinte  |
| ---- | -------------------------- | --------: | ------------------------------------------------------------------------------------------------------------------------ | ------- |
| 0    | Light Rain (`rain`)        |      55 % | Densité 62, Taille 38, Longueur 54, Direction 39, Profondeur 65, Flou 18                                                 | #cee6ff |
| 1    | Rain on Glass (`glass`)    |      85 % | Densité 55, Taille 48, Réfraction 55, Traînée 65, Flou 22, Distorsion 46, Reflets 66, Condensation 42                    | #ecf6ff |
| 2    | Snowfall (`snow`)          |      76 % | Densité 59, Taille 45, Vent 57, Profondeur 78, Flou 46, Turbulences 46                                                   | #f2faff |
| 3    | Moving Fog (`fog`)         |      45 % | Densité 57, Taille 58, Hauteur 68, Profondeur 65, Turbulences 54, Direction 65                                           | #c0d1db |
| 4    | Floating Dust (`dust`)     |      67 % | Densité 56, Taille minimale 20, Taille 36, Halo 64, Turbulences 55, Direction 48, Profondeur 74, Vent 37                 | #ffdb96 |
| 5    | Twinkling Stars (`stars`)  |      83 % | Densité 55, Taille 48, Scintillement 61, Halo 44, Hauteur 65, Pointes 43                                                 | #e2edff |
| 6    | Light Rays (`rays`)        |      44 % | Source X 22, Source Y 0, Largeur 57, Longueur 78, Densité 47, Dérive 34, Douceur 45                                      | #ffe3a3 |
| 7    | Bokeh (`bokeh`)            |      50 % | Densité 47, Taille 62, Flou 43, Contour 53, Profondeur 73, Vent 63                                                       | #ffcd82 |
| 8    | Film Grain (`grain`)       |      36 % | Taille 34, Contraste 48, Poussière 26, Rayures 15                                                                        | —       |
| 9    | TV Static (`staticTv`)     |      38 % | Taille 42, Contraste 66, Balayage 38, Interférences 44                                                                   | —       |
| 10   | VHS (`vhs`)                |      83 % | Balayage 36, Distorsion 42, Séparation RVB 47, Bruit 48, Suivi de piste 46, Usure 52                                     | —       |
| 11   | Glitch (`glitch`)          |      81 % | Fréquence 38, Durée 31, Séparation RVB 48, Décalage horizontal 48, Taille des blocs 42, Bruit 41, Distorsion 38, Aléa 62 | —       |
| 12   | Fireflies (`fireflies`)    |      74 % | Densité 38, Taille 53, Halo 62, Turbulences 74, Scintillement 76, Hauteur 54                                             | #fff27c |
| 13   | Shooting Stars (`meteors`) |      78 % | Fréquence 36, Longueur 52, Direction 31, Taille 53, Halo 52, Hauteur 51                                                  | #d8eaff |
| 14   | Falling Leaves (`leaves`)  |      77 % | Densité 36, Taille 55, Vent 64, Rotation 55, Profondeur 58, Turbulences 55                                               | #e59847 |
| 15   | Light Leaks (`leak`)       |      47 % | Source X 9, Source Y 45, Largeur 49, Dérive 53, Douceur 58                                                               | #ff924f |
| 16   | Northern Lights (`aurora`) |      49 % | Hauteur 42, Largeur 55, Turbulences 53, Densité 42, Dérive 57                                                            | #63f9bf |
| 17   | Embers (`embers`)          |      78 % | Densité 40, Taille 41, Vent 59, Halo 57, Turbulences 55, Longueur 44                                                     | #ff9033 |
| 18   | Heat Distortion (`heat`)   |      80 % | Hauteur 70, Distorsion 54, Taille 40, Turbulences 45, Vent 56                                                            | —       |
| 19   | Old Film (`archive`)       |      72 % | Usure 62, Rayures 46, Poussière 45, Vignettage 58, Tremblement 45, Papillotement 25                                      | #ffdaae |

Les six ambiances fournies associent brume et pluie, rayons et neige, lumière et poussières, étoiles
et météores, film ancien et grain, brume et vitre. **Enregistrer la combinaison** mémorise les
effets visibles dans leur ordre relatif. À la réapplication, ces instances reçoivent de nouveaux
identifiants. Dans un preset de styles, le groupe des effets est facultatif. Pour retrouver les
positions par rapport aux autres éléments, conserver aussi le groupe des calques. Aucun fichier
vidéo n’est requis pour transporter les paramètres.

## Modèle et rendu

- `src/lib/core/screenEffects.ts` définit le catalogue. Le champ `kind` désigne la famille. La clé
  `screen:<UUID>` du dictionnaire `ProjectContent.screenEffects` identifie une instance.
  `layerFlags` porte la visibilité et le verrouillage.
- `OverlayLayerService.getOverlayLayerOrder` est l’ordre unique, du fond vers le premier plan. Le
  filtre de composition global est à la profondeur zéro. L’inspecteur et les lignes de timeline
  reflètent le même ordre. Les commandes dans `src/lib/editor/styles/screenEffects.ts` utilisent la
  session du projet pour l’historique.
- `src/lib/render/nativeProject.ts` projette les instances visibles vers `ProjectMedia.screen`. Les
  contrôles spécifiques forment huit nombres, dans l’ordre des clés du catalogue. Le lecteur
  transmet les modifications dans la composition pour conserver les décodeurs. Le survol est
  éphémère. Le montage et les exports utilisent exclusivement le temps local de l’effet, la vitesse
  et la graine enregistrée. Les plages d’export et les passages sautés conservent le temps du projet
  source.
- `src-tauri/src/render/gpu/screen.rs` sélectionne les effets actifs pour chaque image. Les passes
  alternent entre au plus deux textures intermédiaires par étage, avant ou après le filtre global.
  La dernière passe écrit dans la destination. Les pipelines et les groupes de ressources sont
  réutilisés. Aucun pipeline d’effet n’est créé sans effet actif. Chaque effet supplémentaire
  implique une passe plein écran, sans limite arbitraire de deux.
- Le masque R8 au quart de la largeur et de la hauteur réunit, par maximum, les zones adoucies des
  primitives de sous-titres situées plus bas. Les primitives sont transformées comme dans le rendu
  du texte. Deux effets peuvent réutiliser le masque dans la même image s’ils protègent les mêmes
  lignes avec la même marge. Le shader protège le pixel de destination et les lectures décalées,
  afin d’éviter la copie d’un glyphe voisin.
- Les images et vidéos ordinaires incluent les effets. Une vidéo sur fond transparent les exclut.
  Une exportation audio seule ne passe pas par le compositeur. Les vidéos limitées aux plages de
  récitation conservent les effets à leur temps source.

## Ajouter un effet

1. Dans `screenCatalogue`, ajouter une clé stable et un code numérique inédit. Conserver les codes
   et l’ordre des contrôles déjà publiés. Choisir la catégorie, l’intensité, la teinte ou une chaîne
   vide, et au plus huit contrôles spécifiques avec leurs valeurs par défaut.
2. Traduire la clé et les nouveaux libellés dans les quatre fichiers
   `src/lib/i18n/{fr,en,ar,id}/style/screens.ts`. Les contrôles numériques sont générés par
   `ScreenInspector.svelte`. Si le nouveau filtre traite directement le fond, vérifier la condition
   d’affichage de la fusion dans cet inspecteur.
3. Dans `src-tauri/src/render/shaders/screen.wgsl`, compléter `render` ou l’une des fonctions
   partagées. Les contrôles 1 à 4 se trouvent dans `u.a`, les suivants dans `u.b`. Utiliser le temps
   fourni et le hachage déterministe. Les coordonnées sont corrigées du rapport d’image. Pour une
   distorsion, lire la source par `sample_at` et compléter la condition `post` du fragment final.
4. Capturer une image du vrai moteur sur un fond adapté et placer une vignette JPEG dans
   `static/styles/screens/<clé>.jpg`. Préférer un instant où la signature de l’effet est lisible à
   petite taille.
5. Compléter le nombre de contrôles attendu dans `screen_catalogue_pixels` et le compte de vignettes
   dans `V4Flow.svelte.spec.ts`. Vérifier une composition avec et sans sous-titres, l’ordre avec un
   autre calque, le changement de plage et le retour au même instant.
6. Lancer `npm run verify`, `npm run i18n:audit`, `npm run test:browser -- --run V4Flow` et
   `cargo test --manifest-path src-tauri/Cargo.toml --lib`. Sur une machine équipée d’un GPU,
   ajouter
   `cargo test --manifest-path src-tauri/Cargo.toml --lib -- --ignored --nocapture --test-threads=1 screen_ preview_geometry_matches_export inspector_export preset_matches_png`.
   Mesurer séparément la première utilisation et les images suivantes. Sur Android, contrôler la
   version native et les exports sur appareil.

## Références visuelles

La vitre utilise une implémentation procédurale WGSL inspirée du principe de couches de
[Raindrops on glass, Godot Shaders, CC0](https://godotshaders.com/shader/raindrops-on-glass/).
[Rain Effect, Codrops](https://tympanus.net/Development/RainEffect/) sert de référence visuelle pour
la réfraction, la condensation et les traînées. La simulation est analytique et ne calcule pas les
collisions entre gouttes.
