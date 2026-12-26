# Create, review, and export a batch of projects

Start with two representative items. Check the sources, type, steps, and scope of shared settings.
Success with the first project does not guarantee coverage of every translation or correct framing
of the others. Resolve alerts row by row before sending the batch to render.

## Reference workflow in the English interface

### Create a batch from recordings, projects or a CSV file

1. From Home choose **New Batch**. Select **Quran recitation** or **Speech / video**, name the batch
   and choose **Create Batch**. Keep the two kinds in separate batches.
2. Choose **Add projects**. Use **Files**, **Folder** where available, **Add row** for a link or
   **Library** for an existing project. For a recitation batch you can also use **Recitation
   catalogue**. Choose **Audio & video** for a video source or **Audio only** for audio.
3. For **CSV file**, use **Download CSV template**. A recitation row needs **project_name**,
   **reciter** and **source**, with **filepath_segmentation** available for a matching JSON. In a
   speech row use **speaker**. Use **Preview** to check the file or URL for each row and correct
   invalid rows before adding them.

### Apply shared edits

Select the rows in **Projects**. Check **Apply to** before each action. **Selection**, **Filtered
projects** and **All projects** can affect different counts. Set the reciter or speaker, naming,
status and **Format and resolution**. Review files that need **Relink source**.

Use catalogue timings where available, align the recitations or attach the matching segmentation
JSON. Only reuse one JSON for recordings with identical timing. For batch **AI Segmentation**,
choose **Cloud** or **Local** and check the eligible projects. The choice applies to this run.
Review any existing subtitles before choosing to replace them. If Cloud shows a resume time, leave
the batch running. If Local asks for written approval from Quran Lab, continue only if you have it.

**AI Split Long Subtitles**, **AI Trim Translations** and **Detect quotations and Quran passages**
offer **Community AI** and **Personal API Key** for compatible projects. Check the eligible rows,
then review the results for each project. To use the copy-and-paste method, open a project and use
the corresponding editor tool.

### Match styles and review

Under **Appearance**, apply a local or community preset, or copy style and animations from a
reference. Choose **Style only**, **Animations only** or **Both**. Compare translation matches and
keep current styles for unmatched languages.

Use **Needs review → Review in editor** to inspect flagged passages. Correct project-specific cuts
and words there. Return to the batch and confirm which rows are ready. **Remove from batch**
detaches a project. Check the warning before using **Delete selected**.

### Queue the outputs

Choose **Variants → Add variant** to save an output configuration without changing the sources. For
example, prepare one with only the English translation visible and another with both languages.
Check the ratio, language mapping and filename pattern. Resolve duplicate names.

Open **Export**, choose the output folder and check the ready count. Resolve missing media, silent
tracks and invalid settings first. Queue the ready projects or files, then use **Retry failed
outputs** for exceptions. Inspect one file from each variant in the monitor.

## Further reading

- [Prepare sources and fix a batch CSV import](../lots/import.md)
- [Process a batch and resume projects that need review](../lots/revision.md)
- [Share a style and create multiple variants](../lots/variantes.md)
- [Automatically segment locally or in the cloud](../coran/segmentation.md)
- [Install, add, display and check a translation](../traductions/editions.md)
- [Monitor renders, find and publish the result](../sortie/suivi.md)

**V4 references** —
[BatchWorkspace.svelte](../../../src/lib/components/batch/BatchWorkspace.svelte),
[BatchImportPage.svelte](../../../src/lib/components/batch/BatchImportPage.svelte),
[BatchReviewNavigation.svelte](../../../src/lib/components/batch/BatchReviewNavigation.svelte).

[Manual contents](../README.md)
