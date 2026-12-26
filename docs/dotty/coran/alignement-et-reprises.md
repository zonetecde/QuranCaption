# Retiming the Same Text and Preserving Existing Corrections

## Choose the Right Operation

| Project state                                           | Action to consider                                                                                                           |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| No subtitles                                            | Create segments manually, use timings from a downloaded recitation, or start segmentation.                                   |
| Same verses, different recording, reviewed translations | Check the verse order and repetitions, then choose to retime existing subtitles while preserving translations, if available. |
| The segments are genuinely different                    | Duplicate the project and redo the segmentation in the copy. Replacing subtitles may also replace their translations.        |
| Subtitles are correct, but the active word is missing   | Fill in missing word timings. Check the replacement option before overwriting manual corrections.                            |
| All subtitles have the same delay                       | Try a global offset or an offset from a specific time, checking the first and last segments.                                 |
| Only one cut is problematic                             | Correct its boundaries or words manually.                                                                                    |

## Local, Cloud, or File

For cloud processing, prepare a clean, audible mix. Exclude tracks that should not be analyzed. For
local processing, check engine availability and version. Full local segmentation requires Hafs.
Local word timing uses Hafs references for supported readings. For another reading, listen and check
the differences. For a JSON import, use the expected alignment format, not a project backup or
translation edit.

## Check a Repetition

Find both occurrences in the editing sequence. Compare the first and last words of each, and the
silences around the repetition. The same reference does not guarantee the same duration or
translation result. Check the highlighting of the first word after the pause. To keep a group of
words on screen without changing the audio, review the [merging conditions](conditions-fusion.md).

[Step-by-step segmentation](segmentation.md), [readings](lectures.md) and
[correcting timings](temps-des-mots.md).

**V4 references** —
[AutoSegmentationModal.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/modal/AutoSegmentationModal.svelte),
[LocalWordTimingSetup.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/LocalWordTimingSetup.svelte),
[WordTimingActions.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/WordTimingActions.svelte),
[WordTimingWaveform.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/WordTimingWaveform.svelte).

[Manual contents](../README.md)
