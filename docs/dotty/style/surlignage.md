# Highlighting, background, and revealing the current word

Check that reliable word markers are available. Test a word before it starts, while it is being
recited, and after it ends. The result depends on whether the color and reveal effect persist, and
whether only the current word is shown.

The labels below correspond to interface groups and commands. The controls shown depend on the
project type, target, and whether parent options are enabled.

| Français                                      | English                                   | Role                                                                                                                                            |
| --------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Effet WBW                                     | WBW Effect                                | Apply word-by-word effects when WBW timestamps are available                                                                                    |
| Surligner le mot actuel                       | Highlight current word                    | Enable or disable timed word-by-word highlighting                                                                                               |
| Afficher seulement le mot actuel              | Show current word only                    | Show only the word currently being recited                                                                                                      |
| Couleur du mot                                | Word-by-word color                        | Color applied to highlighted words                                                                                                              |
| Conserver l’effet sur les mots précédents     | Keep effect on past words                 | Keep the WBW effect active on words that have already been recited                                                                              |
| Révéler le style du mot à la récitation       | Reveal specific word style on recitation  | Hide custom word styles until the words are recited                                                                                             |
| Conserver le style du mot après sa révélation | Keep specific word style after revelation | Keep custom styles visible after the associated words have been recited                                                                         |
| Activer le soulignement                       | Enable underline                          | Underline highlighted words                                                                                                                     |
| Épaisseur du soulignement                     | Underline thickness                       | WBW underline thickness in pixels                                                                                                               |
| Lueur du mot                                  | Word glow                                 | Add a glow around highlighted words                                                                                                             |
| Couleur de la lueur                           | Glow color                                | Glow color applied to highlighted words                                                                                                         |
| Flou de la lueur                              | Glow blur                                 | Set the blur radius of the WBW glow                                                                                                             |
| Révéler les mots à la récitation              | Reveal words on recitation                | Keep future words hidden until they are recited, then reveal them                                                                               |
| Toujours afficher le numéro de verset         | Always Show Verse Number                  | Keep the verse number visible at all times during word-by-word highlighting. When disabled, the number appears with the last word of the verse. |
| Fond du mot                                   | Word background                           | Enable a background color behind highlighted words                                                                                              |
| Couleur d’arrière-plan                        | Background color                          | Background color applied to highlighted words                                                                                                   |
| Barre sous le mot                             | Line background                           | Highlight recited words with a rounded background bar style                                                                                     |
| Couleur de la barre WBW                       | WBW bar color                             | Color of the bar applied to highlighted words                                                                                                   |
| Position de la barre WBW                      | WBW bar position                          | Adjust the WBW bar position when the global bar is disabled                                                                                     |
| Hauteur de la barre WBW                       | WBW bar height                            | Adjust the WBW bar height when the global bar is disabled                                                                                       |
| Marge horizontale de la barre WBW             | WBW horizontal padding                    | Add equal horizontal spacing at both ends of the WBW bar                                                                                        |
| CSS personnalisé (mot actuel)                 | Custom CSS (current word)                 | Custom CSS applied to the current WBW word                                                                                                      |
| Activer l’opacité du mot actuel               | Enable current word opacity               | Override the opacity of the current WBW word                                                                                                    |
| Opacité du mot actuel                         | Current word opacity                      | Opacity applied to the current WBW word                                                                                                         |

[Other families](controles.md) and [applying a style](texte.md).

**V4 references** — [labels](../../../src/lib/i18n/fr/editor/styles/namesText.ts),
[descriptions](../../../src/lib/i18n/fr/editor/styles/descriptionsText.ts),
[StyleCategoryBlock.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleCategoryBlock.svelte).

[Manual contents](../README.md)
