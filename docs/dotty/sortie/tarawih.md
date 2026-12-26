# Preserve the recitation and handle prayer pauses

Check how recitation and prayer passages are classified before setting the threshold and margin. A
natural breath is not necessarily a passage to remove. Listen to each join around the final phoneme
and the restart.

## Reference workflow in the English interface

### Mark the passage for export

Start with timed and correctly identified recitation and prayer passages. Duplicate the edit before
making changes to the timeline.

1. Open **Export**, then **Video**. Use **By verse** to select whole verses, or **By time** to
   preview a precise interval. Check the duration under **Marked** before filtering the recording.
2. Check the first and last subtitle edges against the source audio. The filter uses the project's
   timed subtitle clips to locate the recitation. Look for an accurate first syllable and a complete
   final word.

### Set the pause threshold and cut margin

1. Enable **Export only recitation**. It keeps Quran verses, the basmala, isti’adha, and Amin. It
   can skip marked takbirs, taslim, other non-Quran passages, and long gaps.
2. Try a **Minimum silence for a cut (ms)** of 200 and a **Cut margin (ms)** of 50 to reproduce the
   example. A higher silence threshold preserves shorter pauses. A larger margin keeps more sound
   before and after each retained passage.
3. Compare **Marked**, **Removed**, and **Output**. The tutorial starts with a marked duration of
   one minute and 28.05 seconds and produces one minute and 27.13 seconds at those settings.

### Listen through the exported joins

1. Use **Play selection** and make a short proof with **Export Video**. Listen around a join and
   check whether either verse loses a sound or starts too quickly.
2. Increase the cut margin or minimum silence if the pause feels clipped. Look for any large
   discrepancy in the output duration, then give the final filtered video a clear filename.

Listen to the final consonant on each side of a cut. Increase the margin for clipped sounds and the
silence threshold for natural pauses.

## Further reading

- [Export a full video, a range, or clips](../sortie/video.md)
- [Shift, crop by verse, and prepare a Hifz repetition](../coran/outils.md)

**V4 reference** —
[ExportVideo.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportVideo.svelte).

[Manual contents](../README.md)
