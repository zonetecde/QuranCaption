# Correct a Transcription, Then Rearrange the Sentences

## Add Arabic vowel marks (tashkeel, harakat, تشكيل)

In a Speech project open **Subtitles → Tools → AI tools → Add tashkeel (harakat)**. Unlock the
speech track first. Choose **Community AI**, **Personal key** or **Copy and paste**. Check the
Arabic subtitles and ordinary quotations when the result returns. This tool adds vowel marks while
keeping letters, punctuation, existing marks and fragment order. It leaves identified Quran passages
and translations alone. If nothing is eligible, check whether all Arabic text was marked as Quran.
For wording changes use transcript correction separately.

[Speech tools](../../../src/lib/components/projectEditor/tabs/speechSubtitles/SubtitlesEditorSettings.svelte),
[dialog](../../../src/lib/components/modals/tools/SpeechTashkeelModal.svelte) and
[validation](../../../src/lib/services/subtitles/SpeechTashkeel.ts).

## The words do not match what was spoken

1. In the transcription inspector, open **Correct Transcription Errors**. Run the text analysis on
   existing subtitles. Audio transcription and text correction are separate.
2. For Arabic sentences written phonetically, enable conversion if desired. Keep names and isolated
   words in context. Do not treat dialectal phrasing as an error simply because it is unusual.
3. Compare **Original Transcription** and **Suggested Correction**. Listen to the passage.
   Contextual suggestions are based on the text. Only listening can verify the words actually
   spoken.
4. Select safe corrections. For an incoherent passage, adjust the reconstruction, then confirm it
   after listening. Review alerts may persist after closing or applying. Return to the flagged
   items.
5. After applying, review word timings, translations, and styles. A correction that changes word
   segmentation may require realignment.

Structured passages, quotations, Quran references, custom styles, alignments, or merges may make a
segment ineligible. If the list is empty, check the sentence structure in the manual editor. If the
project was modified during analysis, start again from its current version.

## The words are correct, but the sentence is split in the wrong place

Use **Rearrange subtitles by meaning** to review the boundaries. Check the duration and available
words, then compare the suggestions with the breathing pauses. Listen before and after each changed
boundary. Preserve quotations and references. For a single timed boundary, prefer
[moving words at a clip edge](../montage/gestes-et-limites.md).

## Merge into one subtitle in a speech track

1. Find two consecutive segments that touch. They must have the same audio association. If the audio
   clip IDs differ, structural merging is rejected. Check the locks and the shared boundary.
2. Show merge junctions in the timeline. On the source text track, open the context menu at their
   junction and choose **Fusionner en un seul sous-titre / Merge into one subtitle**. This command
   is specific to the speech track.
3. Merging replaces the segments with a single clip extending from the first start to the last end.
   The text parts and their translations are combined. Any affected visual merge groups are cleared.
   Word timings and their links are recomposed only if all segments have aligned words.
4. Listen to the whole sentence again, review the translations, and check alignment and styles. Undo
   the change if the split should remain. To keep the segmentation intact and change only the
   display, use [visual merging](../coran/fusion-visuelle.md).

The timeline command is defined in
[MergeControls.svelte](../../../src/lib/components/projectEditor/timeline/MergeControls.svelte), and
its controls in
[SpeechTrack.svelte.ts](../../../src/lib/classes/timeline/tracks/SpeechTrack.svelte.ts).

For a missing passage, return to [manual or automatic transcription](transcrire.md). To identify a
quotation, use [reference detection](detection.md).

**V4 reference files** —
[CorrectTranscriptionModal.svelte](../../../src/lib/components/modals/tools/CorrectTranscriptionModal.svelte),
[SubtitleCorrectionService.ts](../../../src/lib/services/subtitles/SubtitleCorrectionService.ts),
[RearrangeSubtitlesModal.svelte](../../../src/lib/components/modals/tools/RearrangeSubtitlesModal.svelte),
[SubtitleRearrangementService.ts](../../../src/lib/services/subtitles/SubtitleRearrangementService.ts).

[Manual contents](../README.md)
