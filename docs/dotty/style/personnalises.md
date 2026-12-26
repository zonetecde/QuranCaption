# Images, custom text, and speaker name

Create a standalone text or image element and set its range. For a speech speaker’s name, check the
dedicated settings. Check its visibility during pauses and for any overlap with quotations.

The labels below match the interface groups and commands. The controls shown depend on the project
type, target, and whether parent options are enabled.

| Français                         | English              | Role                                                                                                                                                                                                 |
| -------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Texte personnalisé               | Custom Text          | Add text to the video. Supported tags are `<number>`, `<surah>`, `<verse>`, `<min-range>`, `<max-range>`, `<transliteration>`, `<translation>`, `<arabic>`, `<translation-[language-code]>`, `<br>`. |
| Styles de texte                  | Text Styles          | Customize text styles                                                                                                                                                                                |
| Image personnalisée              | Custom Image         | Add an image to the video                                                                                                                                                                            |
| Chemin du fichier                | File Path            | Path to the image file                                                                                                                                                                               |
| Toujours afficher                | Always Show          | Always show (ignore timing)                                                                                                                                                                          |
| Afficher les salawat avec ﷺ      | Display salawat as ﷺ | Display full Arabic prayers upon the Prophet as ﷺ without changing the source text or word timings. Applies to regular text and quotations.                                                          |
| Sens du texte                    | Orientation          | Choose the reading direction for subtitles, left to right or right to left.                                                                                                                          |
| Nom de l’intervenant             | Speaker Name         | Control the display of the speaker’s name                                                                                                                                                            |
| Afficher le nom de l’intervenant | Show Speaker Name    | Show or hide the speaker’s name                                                                                                                                                                      |
| Toujours afficher                | Always Show          | Always show the speaker’s name (ignore timing)                                                                                                                                                       |
| Position verticale               | Vertical Position    | Change the vertical position of the speaker’s name (pixels from center)                                                                                                                              |
| Position horizontale             | Horizontal Position  | Change the horizontal position of the speaker’s name (pixels from center)                                                                                                                            |
| Format du texte latin            | Latin Text Format    | Speaker name format. Use `<arabic>` and `<transliteration>` to customize it.                                                                                                                         |
| Afficher en arabe                | Show Arabic          | Show the speaker’s name in Arabic                                                                                                                                                                    |
| Afficher en latin                | Show Latin           | Show additional Latin text (see Latin Text Format)                                                                                                                                                   |
| Taille                           | Size                 | Size of the speaker’s calligraphic Arabic name                                                                                                                                                       |
| Espacement                       | Spacing              | Spacing between the speaker’s Arabic name and its Latin equivalent                                                                                                                                   |
| Opacité                          | Opacity              | Adjust the opacity of the speaker’s name                                                                                                                                                             |
| Style du texte latin             | Latin text style     | Font, color, and opacity of the Latin text.                                                                                                                                                          |
| Plages temporelles               | Time Ranges          | Configure multiple display ranges                                                                                                                                                                    |

[Other groups](controles.md) and [applying a style](texte.md).

**V4 references** — [labels](../../../src/lib/i18n/fr/editor/styles/namesVideo.ts),
[descriptions](../../../src/lib/i18n/fr/editor/styles/descriptionsVideo.ts),
[StyleCategoryBlock.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleCategoryBlock.svelte).

[Manual contents](../README.md)
