# Preparing Sources and Fixing a CSV Batch Import

Create a batch of recitations or speeches from the home screen. Keep the two types separate. For the
first attempt, use a short file and a second project with a real challenge, such as a different
framing.

## Choose an input

| Source                           | Check before importing                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Local file or folder, if offered | Check the format, that it is available on disk, and that it contains the expected audio.                 |
| Row with a URL                   | Check the address, media availability, and permission to reuse it.                                       |
| Library                          | Check the project type. If the project is already attached to a batch, read the independent-copy prompt. |
| Recitation catalog               | Check the surah, the exact recording, and whether associated timings are available.                      |
| CSV                              | Download the template, keep its delimiters, and validate the preview before creating projects.           |

## CSV columns

- `project_name` must contain a usable name. Check for prohibited characters and unmatched quotation
  marks.
- `reciter` identifies the reciter. Use `speaker` for the speaker in a speech.
- `source` identifies the source file or address. Check each location on the machine that will
  perform the import.
- `filepath_segmentation` is optional. Use a segmentation file that matches **this recording and
  this edit**. The same surah does not guarantee the same timings.

If an optional column appears in the header, keep the expected number of fields on every row. Fix
errors identified by line number. For an audio-only file, choose audio mode. For a video with
speech, audio and video mode shares the media between the two tracks. Listen to a sample before
processing the entire batch.

[Batch overview](../sortie/lots.md) and [review by project](revision.md).

**V4 references** —
[BatchImportPage.svelte](../../../src/lib/components/batch/BatchImportPage.svelte),
[batchCsv.ts](../../../src/lib/services/batch/batchCsv.ts),
[BatchMediaService.ts](../../../src/lib/services/batch/BatchMediaService.ts).

[Manual contents](../README.md)
