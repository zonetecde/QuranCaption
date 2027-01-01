# Trim translations manually, reuse community splits, or trim with AI

Splitting is necessary when a verse spans multiple Arabic subtitles. If the list is empty, check the
edition, the verse text, its fragments, and the filter for items already reviewed. For a translation
with a different word order, compare manual selection with visual merging.

AI trimming and community splits preserve the edition’s original spacing after an em dash. An extra
space after that dash in an AI reply does not require manual correction.

## Reference workflow in the English interface

### Divide a verse manually

Open the first part in **Translations**. Read the full sentence and listen. Drag over the translated
words that belong here. Tap a word to adjust the end. Move to the next part and pick up where you
stopped. Use **Manual text** when the translation changes word order too much for a continuous
selection.

Keep an intentional repetition if the Arabic repeats it. If English only makes sense as a complete
clause across two parts, visually merge that translation. Recheck links and word styles after
editing the wording.

### Reuse a previous split

Open **Tools → Fetch**, choose the edition, and select **Fetch translations from other projects**.
To look for an exact match online, open the edition’s details and select **Fetch translations from
the community**. Matches are checked per Arabic word range and edition. A partial match leaves the
other subtitles available for editing. After community matches are applied, the list opens at the
first subtitle that still needs attention. Choose **Show all subtitles** to see completed matches
again. If every subtitle is complete, the full list stays available.

When you trim an incomplete verse with AI, the model reconsiders community matches together with the
missing passages. Your reviewed selections stay protected unless you include them.

In **Settings → Telemetry**, turn off **Share my translation splits** to disable contributions for
this installation. When enabled, a successful recitation video export shares the public edition
text, Arabic excerpts, selected word ranges, timings and an installation identifier. Free text,
private editions, unchanged AI and community results, and media are excluded.

### Trim translations with Community AI, an API key, or a copied prompt

Split a verse across at least two Arabic subtitles and add a Quran translation edition. In
**Translations**, choose **Trim with AI** above the passages, or open it from **Tools**. If
prompted, select the edition. Check **Eligible verses** and leave **Include translations already
reviewed** unchecked to preserve your verified work.

1. For **Community AI**, read the data notice and select **Accept and continue** if prompted. Check
   the available allowance and choose **Send**. Read the proposed portions in order, then choose
   **Apply**. If a limit interrupts the run, check which completed batches are available before
   applying. If a verse fails validation, you can still apply the other valid verses. The skipped
   verse stays unchanged. If the AI declines a passage, try fewer verses or split it manually.
2. For **Personal key**, configure your text AI endpoint, model, and API key in Settings. Check
   **Current model**, **Endpoint**, and the batch preview. Choose **Run Advanced AI Trimming**. The
   app applies validated batches as they finish. Check **Recent activity** for rejected or
   incomplete batches.
3. For **Copy and paste**, choose **Prepare prompts**, then **Copy prompt**. Paste it into a fresh
   conversation in your AI chat. Paste the complete reply into Quran Caption and choose **Check
   reply and continue**. Use **Copy retry prompt** for any rejected batch. Once all replies are
   validated, the app applies the splits.

In **To review**, listen across the boundary between two translated portions. If a portion is
missing words or repeats a phrase, reopen it and use **Back to word selection** if shown. Adjust the
highlighted words, then use the status button to **Mark as reviewed**. If there are no eligible
verses, check for a split Arabic verse, an edition with text for that verse, and the review filter.

The three methods above are for an individual project. The batch translation tools offer **Community
AI** and **Personal API Key**.

### Check the selected range and changed translations

Check the chosen occurrences, especially repeated verses. Only the selected passages should be sent.
If you edited the translation during a Community AI run, compare the affected text before choosing
**Apply AI changes**. Cancel to keep your edits. If the source cuts or targets have changed and a
result can no longer be applied, reopen the tool and regenerate for the current range.

### Report a community or AI split

In **Translations**, look beside the status on the translation card. Choose the separate flag
**Report an issue with this translation**. The status button itself changes the review state. The
report sends a reference to the published split and leaves your project unchanged. A check mark
indicates the report was sent. The same version cannot be reported twice.

The flag requires a matching published Community or AI-trimmed segment. A personal edition, a manual
edit, a different Arabic boundary or changed translated words can remove it. A message that the
split changed means the published version is no longer current. Review the current result first.

[Trim confirmation](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/AskIAModal.svelte)
and
[report button](../../../src/lib/components/projectEditor/tabs/translationsEditor/workspace/translation/Translation.svelte).

### Review and emphasize

Use **Review subtitles** to work through unassigned words, repetitions, and mismatched overlaps.
**Review translations with AI** flags potential issues with meaning and boundaries without rewriting
the text. Open the **Translation issues** filter for problems that need a closer look. Reopen
flagged rows, resolve them, and mark them reviewed. Clear search and status filters to see hidden
passages again.

Use the bold assistant for selective emphasis or **AI WBW Translation Assistant** for word links.
The latter replaces mappings in the processed range. Check idioms and phrases whose word order
differs. These tools change emphasis or links independently of subtitle timing.

## Further reading

- [Check coverage, meaning errors, and bold text](../traductions/controle.md)
- [Reuse a split, manage notes, and preserve edits](../traductions/recuperation-et-notes.md)
- [Merge or separate the display track by track](../coran/fusion-visuelle.md)
- [Choose between Community AI, a personal key, and copy-and-paste](../assistance/acces-ia.md)
- [Link translated words to the Arabic rhythm](../traductions/lier-les-mots.md)

**V4 references** —
[TelemetrySettings.svelte](../../../src/lib/components/settings/TelemetrySettings.svelte),
[AdvancedAITrimmingTab.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/AdvancedAITrimmingTab.svelte),
[WordsSelector.svelte](../../../src/lib/components/projectEditor/selection/WordsSelector.svelte),
[AiTranslationReviewModal.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/AiTranslationReviewModal.svelte).

[Manual contents](../README.md)
