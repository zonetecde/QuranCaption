# Reuse a Split, Manage Notes, and Preserve Corrections

## Resume Existing Work

1. Compare the reference, the exact edition, and the boundaries of the Arabic fragments. Two
   translations in the same language are not interchangeable. Keep a copy if you need to preserve
   manual choices.
2. For an edition already worked on elsewhere, open **Tools → Fetch** and choose to fetch from other
   projects. Review the result on a simple occurrence, then on a repeated one.
3. For community splits, check the data proposed for submission. **Use community splits** compares
   the edition, verse text, and Arabic splits. Intact passages are filled automatically only when
   the match is compatible.
4. Find fetched lines using the appropriate filter. If the recitation break differs, start again
   with the manual selector or [assisted splitting](decoupage.md). Never move Arabic boundaries just
   to get a match.

## Footnotes

For an edition that contains notes, check the option to include them in the video when adding it.
Compare one verse with a reference and another without. Check the note’s readability and duration in
the preview, especially after changing the words, range, or grouping. A note associated with a
translation is not an additional edition.

## Before Resetting

| Operation                           | What to check                                                                                         |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Hide the track                      | The text remains in the project.                                                                      |
| Reset inline formatting             | Custom emphasis is removed.                                                                           |
| Reset the translation               | Manual changes are lost and the original source is restored.                                          |
| Remove the edition from the project | Corrections and assisted translations for this edition are lost in this project.                      |
| Delete a local resource             | Texts already saved in projects remain in place. You may need to reinstall the resource for new uses. |

[Language inventory](diagnostic-langues.md) and [review checks](controle.md).

**V4 references** — [communitySplits.ts](../../../src/lib/services/translations/communitySplits.ts),
[TranslationFetchService.ts](../../../src/lib/services/translations/TranslationFetchService.ts),
[translationNotes.ts](../../../src/lib/services/translations/translationNotes.ts),
[footnotes.ts](../../../src/lib/services/translations/footnotes.ts).

[Manual contents](../README.md)
