# Insert a spoken quotation or Quran reference

In the transcript, keep the introduction and conclusion as ordinary speech. For the Quran, select
the referenced passage. For other types of quotations, use the quotation block. Replay the
boundaries to avoid converting the speaker’s commentary into a verse.

## Reference workflow in the English interface

### Insert a Quran verse or a spoken quotation by hand

Open the speech subtitle in **Transcript**. Place the insertion point where the speaker begins
quoting. Choose **Insert verse**, find the surah and ayah, then choose the recited words and confirm
the passage. Continue the speaker’s explanation in the normal text field after the Quran block.

Choose **Insert quotation** for a reported statement. On selected words use **Convert to quotation**
or **Convert to normal text** to correct a classification. Listen to the surrounding sentence before
deciding where the quote ends.

### Find quotations across the talk

In **Subtitles → Inspector**, open **Detect quotes and Quran verses**. Choose **Quran quotations**,
**Other quotations** or both. Choose **Community AI**, **Personal key** or **Copy and paste**. With
**Copy and paste**, prepare the prompt and check the full reply in the app. Compare **Before** and
**After** with the recording.

Select the confirmed entries you want and choose **Apply selected annotations**. Overlapping
proposals and Quran references marked **Needs review** require manual correction. Detection keeps
subtitle timing, gaps and existing annotations. Check any passages protected by word mappings or
custom inline styles yourself.

### Check the context

Replay from the sentence before the quotation through the sentence after it. Check the reference,
the quoted words, punctuation on either side, and translations of newly separated portions. A common
religious expression alone is not sufficient evidence of a verse.

## Further reading

- [Detect and validate references in a talk](../discours/detection.md)
- [Translate a lesson and its quoted verses](../discours/traduire.md)

**V4 landmarks** —
[StructuredTranscriptEditor.svelte](../../../src/lib/components/projectEditor/tabs/speechSubtitles/transcriptComposer/StructuredTranscriptEditor.svelte),
[QuranPassageSelector.svelte](../../../src/lib/components/projectEditor/tabs/speechSubtitles/transcriptComposer/QuranPassageSelector.svelte).

[Manual contents](../README.md)
