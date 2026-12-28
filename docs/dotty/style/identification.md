# Surah, reciter, verse number, and styling

Distinguish between the number rendered in the Arabic line and the separate verse container. To hide
a name, disable its element. Keep project information if it remains useful for exports or the
library.

## Choose calligraphy and place the verse number

- In **Style**, target **Arabic**, then **Quran → Verse Number**. Enable **Show Verse Number** and
  use **Verse Number Style** to preview a marker. With the default style, if the selected font draws
  the digits separately, Quran Caption uses Hafs for the verse number alone. **Keep Verse Number
  with Last Word** is on by default. It can extend past the subtitle width. Turn it off if that
  causes clipping. **Verse Number on New Line** takes precedence.
- For a surah heading, open the surah name element in the composition and choose **Calligraphy
  Style**. For the reciter, check the project's identity and the Arabic design available for that
  name. Expand the gallery for more choices. Additional artwork downloads on demand. If it cannot
  load, retry with a connection or use an available built-in design.
- In the format field, **First verse** and **Last verse** follow the current surah in the export
  range. **Verse number** follows the current verse. In a gap it keeps the preceding verse or uses
  the first verse before playback begins. Check the preview after changing the export range.

[Calligraphy gallery](../../../src/lib/components/projectEditor/tabs/styleEditor/controls/CalligraphyControl.svelte),
[reciter](../../../src/lib/components/projectEditor/tabs/styleEditor/controls/ReciterControl.svelte),
[text tags](../../../src/lib/components/shared/QuranTextTags.svelte),
[verse number options](../../../src/lib/components/projectEditor/tabs/styleEditor/styleDependencies.ts).

The labels below correspond to interface groups and commands. The displayed controls depend on the
project type, target, and whether parent options are enabled.

| Français                      | English             | Role                                                                                                                                                                                        |
| ----------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nom de la sourate             | Surah Name          | Control the display of the surah name                                                                                                                                                       |
| Afficher le nom de la sourate | Show Surah Name     | Show or hide the surah name                                                                                                                                                                 |
| Toujours afficher             | Always Show         | Always show the surah name (ignore timing)                                                                                                                                                  |
| Position verticale            | Vertical Position   | Change the vertical position of the surah name (pixels from center)                                                                                                                         |
| Position horizontale          | Horizontal Position | Change the horizontal position of the surah name (pixels from center)                                                                                                                       |
| Format du texte latin         | Latin Text Format   | Format for displaying the surah name. Accepted tags are `<number>`, `<surah>`, `<transliteration>`, `<translation>`, `<min-range>`, `<max-range>`, `<translation-[language-code]>`, `<br>`. |
| Afficher en arabe             | Show Arabic         | Show the surah name in Arabic                                                                                                                                                               |
| Afficher en latin             | Show Latin          | Show additional Latin text (see Latin Text Format)                                                                                                                                          |
| Style de calligraphie         | Calligraphy Style   | Choose the calligraphy font for the surah name                                                                                                                                              |
| Taille                        | Size                | Scale of the surah calligraphy                                                                                                                                                              |
| Espacement                    | Spacing             | Adjust the spacing between the Arabic surah name and its Latin equivalent                                                                                                                   |
| Opacité                       | Opacity             | Adjust the opacity of the surah name                                                                                                                                                        |
| Style du texte latin          | Latin text style    | Font, color, and opacity of the Latin text.                                                                                                                                                 |
| Nom du récitateur             | Reciter Name        | Control the display of the reciter name                                                                                                                                                     |
| Afficher le nom du récitateur | Show Reciter Name   | Show or hide the reciter name                                                                                                                                                               |
| Toujours afficher             | Always Show         | Always show the reciter name (ignore timing)                                                                                                                                                |
| Position verticale            | Vertical Position   | Change the vertical position of the reciter name (pixels from center)                                                                                                                       |
| Position horizontale          | Horizontal Position | Change the horizontal position of the reciter name (pixels from center)                                                                                                                     |
| Format du texte latin         | Latin Text Format   | Format for displaying the reciter name. Accepted tags are `<number>`, `<transliteration>`, `<arabic>`, `<br>`.                                                                              |
| Afficher en arabe             | Show Arabic         | Show the reciter name in Arabic                                                                                                                                                             |
| Micro                         | Microphone          | Show a microphone to the left of the name                                                                                                                                                   |
| Afficher en latin             | Show Latin          | Show additional Latin text (see Latin Text Format)                                                                                                                                          |
| Taille                        | Size                | Size of the Arabic calligraphy for the reciter name                                                                                                                                         |
| Espacement                    | Spacing             | Adjust the spacing between the Arabic reciter name and its Latin equivalent                                                                                                                 |
| Opacité                       | Opacity             | Adjust the opacity of the reciter name                                                                                                                                                      |
| Style du texte latin          | Latin text style    | Font, color, and opacity of the Latin text.                                                                                                                                                 |
| Conteneur du verset           | Ayah Container      | Add a decorative background image behind the verse                                                                                                                                          |
| Afficher le cadre du verset   | Show Ayah Container | Show the decorative frame behind the verse                                                                                                                                                  |
| Image du conteneur            | Container Image     | Select a decorative container image for the verse                                                                                                                                           |
| Position verticale            | Vertical Position   | Change the vertical position of the container (pixels from center)                                                                                                                          |
| Position horizontale          | Horizontal Position | Change the horizontal position of the container (pixels from center)                                                                                                                        |
| Largeur                       | Width               | Container width as a percentage (stretches the image if the aspect ratio is not preserved)                                                                                                  |
| Hauteur                       | Height              | Container height as a percentage (stretches the image if the aspect ratio is not preserved)                                                                                                 |
| Étirement                     | Stretch             | Stretch the image to fill the container (otherwise, it scales to preserve the aspect ratio)                                                                                                 |
| Styles de texte               | Text Styles         | Change the display style of the verse number                                                                                                                                                |

[Other groups](controles.md) and [applying a style](texte.md).

**V4 references** — [labels](../../../src/lib/i18n/fr/editor/styles/namesVideo.ts),
[descriptions](../../../src/lib/i18n/fr/editor/styles/descriptionsVideo.ts),
[StyleCategoryBlock.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleCategoryBlock.svelte).

[Manual contents](../README.md)
