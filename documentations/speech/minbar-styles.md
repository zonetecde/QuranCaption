# Styles et composition des discours

## Périmètre du port

Le projet `speech` reprend les sélecteurs et les réglages de Minbar dans les panneaux de la V4. Le
même projet peut contenir plusieurs langues. Chaque langue a une collection principale et deux
collections de fragments. Le choix reste local à l'éditeur de styles du projet.

| Fonction de Minbar              | Adaptation V4                                                                                                                                                                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Texte courant, Coran, citations | Le nom interne `arabic` désigne la source dans les API de styles existantes. L'interface affiche la langue du discours. Les deux autres sélecteurs utilisent les suffixes `-quran` et `-citation`.                                                    |
| Éditions de traduction          | Les trois collections sont créées ensemble. L'affectation d'une édition d'un preset à une autre copie les trois collections et exclut les surcharges et images clés locales aux clips.                                                                |
| Texte original                  | Scheherazade New, orientation, couleur, interlettrage, taille et mise en forme par mot. Le remplacement des formules de salutation par ﷺ préserve le texte enregistré et les indices de tous les mots couverts.                                       |
| Passages coraniques             | Plages de mots canoniques, QPC V1/V2, variante Tajweed, Uthmani, IndoPak et texte minimal, numéro de verset et crochets. Les crochets intermédiaires sont omis entre les deux parties contiguës d'un même verset.                                     |
| Traductions structurées         | Le brouillon conserve l'ordre des ancres. `ProjectTranslation.resolveSpeechQuranText` fournit la traduction officielle, sa sélection partielle ou le texte manuel. Les styles par mot utilisent le texte résolu sans les numéros ajoutés à l'écran.   |
| Citations                       | La couleur, la police, la taille et les effets s'appliquent au fragment source ou traduit. Les surcharges sont résolues avec l'identifiant du clip qui contient la citation.                                                                          |
| Groupes visuels                 | La fusion peut viser la source, la traduction ou les deux. Les temps restent ceux de chaque clip. Un mot traduit peut correspondre à plusieurs mots source.                                                                                           |
| Intervenant                     | Le calque de nom partagé conserve ses positions, plages de visibilité, format, calligraphie et texte latin. Pour un discours, il utilise le catalogue des intervenants et la fonte Speakers. Un nom personnalisé peut être affiché sans calligraphie. |
| Mobile                          | Les sélecteurs de fragments utilisent les panneaux adaptatifs de la V4 et des boutons tactiles. Le redimensionnement, le déplacement et le menu de style passent par les contrôles de la prévisualisation existante.                                  |

## Rendu partagé

`nativeCaptions` établit les intervalles communs à la prévisualisation et à l'export.
`speechCaptions` résout les textes, les temps et les styles à partir de la révision du projet
fournie par l'appelant. Chaque fragment référence les propriétés de sa catégorie dans le paragraphe.
Le fond, la largeur, la hauteur, la position et les transformations restent communs à la ligne de
sous-titres.

Le moteur Rust utilise les mêmes glyphes et le même atlas pour les deux types de projets. Les
paragraphes parlés passent par Unicode Bidirectional Algorithm avant le façonnage et l'ordre visuel
est calculé par ligne après la césure. Les glyphes privés de QPC et ses codes ASCII sont traités
comme des caractères arabes pour cette étape. Les mots conservent leurs indices temporels dans
l'ordre logique.

La fenêtre d'export précharge les références et le catalogue des intervenants. Elle refuse les
références coraniques invalides avant d'envoyer la scène au moteur. Aucun instantané du DOM n'entre
dans le MP4.

## Validation et limites

- `tests/server/lib/render/SpeechCaptions.spec.ts` compare les scènes avant et après sauvegarde,
  avec un discours mêlant transcription, citation, verset partiel et traduction. Les glyphes de la
  page et le corpus sont simulés. Le test vérifie aussi la fusion visuelle, le regroupement des
  timings de la salutation et le transfert des styles de traduction entre éditions.
- `speech_bidi_levels_and_order` vérifie les niveaux de direction d'une phrase mêlant texte latin,
  arabe et codes privés. Les tests de scène vérifient les données transmises au moteur. Une
  comparaison des pixels et un essai tactile relèvent des vérifications sur appareil.
- Comme pour la récitation, le rendu des polices système dépend de leur disponibilité sur la
  plateforme. Les polices embarquées évitent cette dépendance pour les styles source par défaut. Les
  fonctionnalités CSS arbitraires du navigateur restent limitées aux propriétés reconnues par la V4.
- Chaque passage coranique constitue une unité de style dans le texte source. Les styles traduits
  sont indexés par occurrence, puis par mot de la traduction. Les timings du rendu utilisent les
  mots du verset développé. Le moteur conserve la variante Hafs sur les passages cités et ne propose
  pas de sélecteur de riwaya dans ce mode.
