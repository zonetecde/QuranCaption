# Reading, numbering, and typography

Under **Style**, select the track. First set the available reading and font, then the maximum line
length, size, and line height. Compare the symbols at the top and bottom. Quran-specific options do
not apply to all texts.

## Right-to-left translations and Urdu

In **Style**, select the translation edition and check **Right-to-Left**. Compare the first line and
punctuation using the intended font. A style preset preserves the edition’s direction, even when
applied across a batch. For Urdu, check the joined lam-alef in preview before exporting. Keep the
source text in reading order.

[Preset application](../../../src/lib/services/styles/StylePresetApplicationService.ts),
[imported direction](../../../src/lib/services/project/migration/convert.ts) and
[glyph rendering](../../../src-tauri/src/render/text/glyphs.rs).

## Controls

The labels below reflect the interface groups and commands. The controls shown depend on the project
type, target, and whether parent options are enabled.

| Français                                | English                    | Role                                                                                                         |
| --------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Général                                 | General                    | General subtitle style options                                                                               |
| Afficher les sous-titres                | Show Subtitles             | Show or hide subtitles                                                                                       |
| Utiliser la couleur de la traduction    | Use Translation Text Color | New translations use the text color for verse numbers by default. Existing translations keep their settings. |
| Afficher le numéro de verset            | Show Verse Number          | Show or hide verse numbers                                                                                   |
| Utiliser la couleur du texte coranique  | Use Quran Text Color       | Use the Quran text color for the verse number. Disable this option to choose a different color.              |
| Numéro de verset sur une nouvelle ligne | Verse Number on New Line   | Always place the verse number on a new line                                                                  |
| De droite à gauche                      | Right-to-Left              | Set the text direction to right-to-left                                                                      |
| Parenthèses décoratives                 | Decorative Brackets        | Enclose Quran passages in decorative brackets. In Speech, set this separately for each translation.          |
| Style des parenthèses                   | Decorative Brackets Style  | Choose the glyph pair for decorative brackets (opening first, closing second). Uses the QPC2BSML font.       |
| Riwayah                                 | Riwayah                    | Choose the Quran reading used for Arabic subtitles.                                                          |
| Mushaf                                  | Mushaf                     | Choose the Arabic script source for Quranic subtitles.                                                       |
| Phonétique                              | Phonetics                  | Display the pronunciation below each Arabic word.                                                            |
| Traduction mot à mot                    | Word-by-word translation   | Display the meaning of each Arabic word below it.                                                            |
| Langue de traduction                    | Translation language       | Choose the language for the word-by-word translation.                                                        |
| Taille du texte (%)                     | Text size (%)              | Set the text size relative to the Arabic word.                                                               |
| Opacité du texte (%)                    | Text opacity (%)           | Set the phonetics opacity.                                                                                   |
| Écart sous l’arabe (px)                 | Gap below Arabic (px)      | Set the space between each Arabic word and the text below it.                                                |
| Taille du texte (%)                     | Text size (%)              | Set the text size relative to the Arabic word.                                                               |
| Opacité du texte (%)                    | Text opacity (%)           | Set the translation opacity.                                                                                 |
| Écart avant la traduction (px)          | Gap above translation (px) | Set the space above the translation, below the phonetics if enabled.                                         |
| Style de la basmala                     | Basmala Style              | Use the current Arabic font or choose from 122 calligraphic basmalas.                                        |
| Échelle de la basmala                   | Basmala Scale              | Enlarge or shrink the predefined calligraphic basmalas independently of other subtitles.                     |
| Style de l’istiʿādha                    | Istiadha Style             | Use the current Arabic font or choose from 16 calligraphic istiʿādhas.                                       |
| Échelle de l’istiʿādha                  | Istiadha Scale             | Enlarge or shrink the calligraphic istiʿādhas independently of other subtitles.                              |
| Format du numéro de verset              | Verse Number Format        | Change the verse number format. Supported tags: `<number>`, `<br>`.                                          |
| Position du numéro de verset            | Verse Number Position      | Set the position of verse numbers                                                                            |
| Chiffres du numéro de verset            | Verse Number Numerals      | Choose the numerals used for verse numbers.                                                                  |
| Position verticale                      | Vertical Position          | Change the vertical position of the verse number (pixels from center)                                        |
| Position horizontale                    | Horizontal Position        | Change the horizontal position of the verse number (pixels from center)                                      |
| Style du texte                          | Text Styling               | Control the appearance and formatting of subtitle text                                                       |
| Couleur du texte                        | Text Color                 | Change the text color                                                                                        |
| Couleur du numéro de verset             | Verse Number Color         | Change the verse number color                                                                                |
| Taille de police                        | Font Size                  | Adjust the text size                                                                                         |
| Famille de police                       | Font Family                | Select the text font family                                                                                  |
| Épaisseur de police                     | Font Weight                | Set the font weight                                                                                          |
| Activer l’italique                      | Enable Italic              | Enable italic styling for the text                                                                           |
| Transformation du texte                 | Text Transform             | Change the text case                                                                                         |
| Espacement des lettres                  | Letter Spacing             | Adjust spacing between characters                                                                            |
| Espacement des mots                     | Word Spacing               | Adjust spacing between words                                                                                 |
| Hauteur de ligne                        | Line Height                | Adjust spacing between lines                                                                                 |
| Hauteur                                 | Height                     | Frame height in logical pixels                                                                               |
| Ancrage X                               | Anchor X                   | Horizontal pivot position as a percentage                                                                    |
| Ancrage Y                               | Anchor Y                   | Vertical pivot position as a percentage                                                                      |
| Ajuster le texte au cadre               | Fit text to box            | Reduce the font size to fit inside the frame                                                                 |
| Fondu d’entrée                          | Fade in                    | Fade-in duration in milliseconds                                                                             |
| Fondu de sortie                         | Fade out                   | Fade-out duration in milliseconds                                                                            |
| Lignes max.                             | Max Line                   | Limit text to a maximum number of displayed lines. Infinite = no limit.                                      |

[Other families](controles.md) and [applying a style](texte.md).

**V4 references** — [labels](../../../src/lib/i18n/fr/editor/styles/namesText.ts),
[descriptions](../../../src/lib/i18n/fr/editor/styles/descriptionsText.ts),
[StyleCategoryBlock.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleCategoryBlock.svelte).

[Manual contents](../README.md)
