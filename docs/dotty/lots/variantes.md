# Share a Style and Produce Multiple Variants

## Distinguish between two goals

- To actually change the appearance of multiple projects, select the rows and choose the appearance
  command. Apply a local or community preset, or copy from a reference project. Select the style,
  animations, or both. Check which existing styles will be replaced.
- To produce multiple files from the same projects, open **Variants → Add variant**. The variant
  describes the output while keeping the source projects unchanged.

## Example with two languages

1. Check the editions added **in each project**. A display variant does not fill in a missing
   translation. When applying a preset, review the automatic matching or manually choose the source
   style to copy. Keep the current styles for languages without a relevant match.
2. Prepare one variant with the source text and English, then a second with the available French
   translation. Set the visible texts or inherit the project’s choices. Check the framing,
   especially if the variants use different formats.
3. If you plan to use a shared background, read the confirmation about replacing the video track. A
   video shared as a silent style element does not provide the recitation. Check the audio
   separately.
4. Give the variants and projects distinct output names. Check for name conflicts and verify the
   destination folder before queuing.
5. Review rows that aren’t ready. Check for a missing project, missing media, an empty audio track,
   invalid duration, missing subtitles, export settings, or a render already in progress. Forcing
   unready projects into the batch does not fix the causes of failure.
6. Check a render from each variant. Retry only the failures after fixing them. **Remove from
   batch** detaches a project. Review the confirmation before permanently deleting anything.

[Prepare the batch](import.md), [configure presets](../style/presets.md), and
[check the queue](../sortie/suivi.md).

**V4 references** — [BatchVariants.svelte](../../../src/lib/components/batch/BatchVariants.svelte),
[BatchStyleService.ts](../../../src/lib/services/batch/BatchStyleService.ts),
[BatchExportService.ts](../../../src/lib/services/batch/BatchExportService.ts),
[ExportBatchGroup.svelte](../../../src/lib/components/export/ExportBatchGroup.svelte).

[Manual contents](../README.md)
