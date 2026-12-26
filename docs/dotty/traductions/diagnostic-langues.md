# Which translations does this project actually contain?

**Question type** — “Is there any French in my project?” Open **Translations**, clear the filters,
and note the list of editions added to the project. Don’t infer any language from the project name,
menu language, a suggestion, a template, or a library search.

| What you see                                  | What you can conclude                                                                                      |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| An edition in the catalog                     | It is listed.                                                                                              |
| An edition installed in the resources         | It is available locally, including for future projects.                                                    |
| An edition in the project’s translation list  | It has been added. Check the language and author, which may distinguish two editions in the same language. |
| Text on a passage line                        | That part is populated. Other passages may be empty.                                                       |
| Text visible in the preview at a given moment | The rendering is visible at that moment. Check other ranges and the exported variant separately.           |
| A lock on the track                           | Editing is restricted. Check visibility separately.                                                        |

## Reading the V4 project file

In the **complete open project**, inspect `content.projectTranslation.addedTranslationEditions`. For
each entry, note `name` as the exact key, and use `language`, `languageCode` if provided, and
`author` to identify it. A list missing from a partial excerpt does not mean the list is empty.

To check whether a phrase is filled in, consult `translations[edition.name]` for the right clip on
the subtitle track, especially `text` and, for speech, the different `parts`. A Quran edition
associated with speech provides its quotations. Don’t present it as a second translation of the
speech.

Entries in `content.timeline.translations`, `content.videoStyle.styles`, layer flags, and templates
store settings. `showInTranslationsEditor` indicates display in the editor. None of these clues
replaces the additions list. A historical catalog match such as `qc-fr-hamidullah` proves nothing on
its own.

## Examples and useful next steps

- **Only English in the project, French in the library** — “The only translation added is English.
  We can improve its contrast while keeping the Arabic.” Don’t ask whether the person wants to edit
  the French.
- **Two English translations** — offer a choice by author or actual title. If only one of the two is
  displayed, explain the difference before editing both.
- **French added but empty here** — find the same passage without a filter. Check the segmentation
  and any [merge](../coran/fusion-visuelle.md). A different color does not create content.
- **French filled in but invisible** — check the line, hiding, layers, ranges, opacity, placement,
  animations, and the export variant settings.
- **No reliable inventory** — state what is visible and check the project edition list before
  drawing a conclusion.

[Add an edition](editions.md) and [apply a style](../style/texte.md).

**V4 references** —
[ProjectTranslation.svelte.ts](../../../src/lib/classes/translations/ProjectTranslation.svelte.ts),
[Edition.ts](../../../src/lib/classes/translations/Edition.ts),
[TranslationLane.svelte](../../../src/lib/components/projectEditor/timeline/TranslationLane.svelte).

[Manual contents](../README.md)
