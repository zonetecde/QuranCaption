# Check coverage, meaning errors, and bold formatting

## Check verse words

Open **Translations**, choose the edition, and display the complete verse with its fragments. Use
**Translation issues**. Examine both sides of each flagged boundary.

On mobile, tap the red triangle beside the language to read the reasons. Close the explanation to
keep the warning, or choose **Ignore warning** to dismiss it for this edition. On desktop, hover
over the triangle to read the reasons and click it to ignore them.

A shared warning disappears on both sides of the boundary. This leaves the review status unchanged.
Use **Undo** to restore the warning. Changing the selected ranges can trigger a new warning.

| Alert                   | Simplified example                                                                       | Check                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Missing                 | Translation split into words 1–3, then 5–8                                               | Was word 4 omitted at the join?                          |
| Duplicate               | The end and beginning of the translations include word 4, with no Arabic repetition      | Assign the word to the correct fragment after listening. |
| Inconsistent resumption | The recitation resumes with repeated words, while the two translated ranges are disjoint | Check the meaning and word order in the target language. |

An intentional resumption, a free-form phrase, or a syntactic inversion requires an editorial
decision. Automatic checking relies on ranges comparable to the source. It does not guarantee
coverage of free-form text. For a partial verse, account for the boundaries actually recited. A
repeated occurrence may need its own review.

## Report a published split

In **Translations**, use the flag beside **AI trimmed** or **Community** to **Report an issue with
this translation**. Only splits linked to a published version have a flag.

When you change the words or boundaries of a published **AI trimmed** result, Quran Caption sends a
low-priority notice with the segment reference. Your replacement text stays on your device. Marking
a line **Reviewed** alone sends nothing. You can still flag the original AI split after reviewing it
until the
[translation card](../../../src/lib/components/projectEditor/tabs/translationsEditor/workspace/translation/Translation.svelte)
reloads. An explicit report takes priority over the automatic notice.

## Assisted review

**Review translations with AI** searches the project translations for obvious issues with meaning,
boundaries, and overlap. It flags lines for review without rewriting them. Compare each flag with
the Arabic and the context, correct the selection or text, then mark the line as reviewed. If the
list appears empty, clear the search and filters. A status describes a work state, never a guarantee
of linguistic accuracy.

## Apply bold without recutting

Choose the edition and range in the AI bolding tool. The tool works with numbered words and returns
indices. Leave the option to include already bold segments turned off if you want to protect them.
Bold formatting may be replaced in the processed segments; italics and underlining are preserved. An
instruction note may persist in the general settings. Check the emphasis at the output size.

[Segmentation](decoupage.md), [links to Arabic](lier-les-mots.md), and
[word styles](../style/mots.md).

**V4 references** — [coverage.ts](../../../src/lib/editor/translations/coverage.ts),
[AiTranslationReviewModal.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/AiTranslationReviewModal.svelte),
[AiBoldModal.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/AiBoldModal.svelte).

[Manual contents](../README.md)
