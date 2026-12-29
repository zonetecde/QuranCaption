# Create Multiple Meaning-Based Clips Without Cutting Up the Project

Use **Export → Video → By meaning** when the source already has subtitles. For a clip with known
boundaries, choose the start and end times or verses directly. Splitting a subtitle line and
creating multiple files are two different operations.

## Recitation

Generate meaning-based ranges. Set a target duration. Enable **Include all verses** to request full
coverage; otherwise, check which passages are intentionally omitted. Review the verse list and
duration warnings. Select a single range to adjust its first and last verses with the selector.
Check for repetitions in the recording.

## Speech

Start with an up-to-date transcript. Choose **Suggest excerpts**, set a maximum duration in seconds,
and optionally specify a theme. Look for an understandable introduction, an explanation, and a
self-contained conclusion. If no complete passage fits, increase the duration. Reject excerpts that
distort the message. If the transcript has changed, generate new suggestions.

## Check Before the Render Queue

Select a card and drag the blue timeline handles to adjust its start and end. Use **Add skip range**
below the cards to omit a section. Cuts share the same timeline positions as **By time** and apply
to every overlapping excerpt. With several cards selected, the handles adjust the last one selected.

Review the start and end of each card. Select multiple cards with Ctrl or Cmd and click, or by touch
in the compact layout. Check the number of files, names, and boundaries. Export the selected
excerpts, then inspect one short and one long output in the monitor.

[Video export](video.md), [prayer pauses](tarawih.md), and [render queue](suivi.md).

**V4 references** —
[MeaningExportModal.svelte](../../../src/lib/components/modals/tools/MeaningExportModal.svelte),
[SpeechMeaningExportService.ts](../../../src/lib/services/export/SpeechMeaningExportService.ts),
[MeaningExportRangeService.ts](../../../src/lib/services/export/MeaningExportRangeService.ts).

[Manual contents](../README.md)
