# Split at stop signs and by length

Use word timings. Compare a passage with a stop sign to one without to understand strict mode. If
the result cuts a sentence awkwardly, check the minimum length, duration, and flexibility before
processing several surahs.

## Reference workflow in the English interface

### Find long captions

Choose a passage with word timings. Include one long subtitle that contains a stop sign and another
that does not.

1. Open **Subtitles → Tools → Mark by length**. Set a word count range and choose **Mark**, then
   open the **Review** list to locate the flagged subtitles.
2. The example is the five-word eighth verse of Al-Waqi’ah. Select it and listen to the recorded
   phrase. Word timestamps determine where the automatic pieces can start and end.

### Compare strict and flexible splits

1. Choose **Split by rules**. In the example, use a maximum of three words, a minimum of two, and a
   maximum duration of six seconds. The duration limit helps with sustained recitation, and the
   minimum keeps tiny fragments from appearing.
2. Turn on **Only split at stop signs** and choose **Split**. This verse has no eligible internal
   waqf mark, so Quran Caption reports that it found no matching split. Captions with a suitable
   mark can split at that mark.
3. Turn the stop-only option off and choose **Split** again. The tool can now use another timed word
   boundary, and the subtitle becomes two clips.

### Check the listening result

1. Zoom into the two clips and play across their join. For a single awkward cut, place the playhead
   inside the caption and use **Split subtitle** at a better word boundary.
2. Preserve natural breathing room and check the new portions in **Translations**. The different
   Arabic break may need its own translation split or a shared display group.

A stop sign marks a possible break in the text. Listen for where this reciter actually stops before
accepting the split.

## Further reading

- [Retrieve and correct word-by-word timings](../coran/temps-des-mots.md)
- [Suggest cuts based on meaning](../coran/decoupe-par-sens.md)

**V4 references** —
[SplitLongSubtitles.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/SplitLongSubtitles.svelte),
[MarkLongSubtitles.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/MarkLongSubtitles.svelte).

[Manual contents](../README.md)
