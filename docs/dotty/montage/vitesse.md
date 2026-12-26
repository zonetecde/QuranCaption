# Slow down a recitation with its subtitles

Choose the audio clip and note the position of a word near its end. Decide whether the subtitles
should follow the new duration. Check the available space after the clip and any locked tracks.
Listen again to that word and the next one to spot any drift.

## Reference workflow in the English interface

### Choose the recitation clip

Use a timed recording and a copy of the project. Note the original duration and choose a
recognizable word near the end.

1. In **Video editor**, use a recitation clip on the audio track that covers most of the project.
   This example uses six timed verses on a separate audio track with a landscape behind them.
2. Right-click the audio clip and choose **Change media speed**. Under **Select asset**, check that
   the selected entry is the clip under **Timeline**. Selecting a source under **Assets** creates a
   separate copy for the media bin.

### Slow down the audio and its captions

1. Choose the **−1.25×** preset to play at 0.80× normal speed. Confirm that the rate readout shows
   **0.80×**.
2. Enable **Adapt subtitles to the new audio duration**, then choose **Apply**. The option is
   available for a qualifying audio track with subtitles. The editor creates a new audio asset,
   updates the timeline clip, and recalculates caption boundaries and available Quran word timings.
3. Look for the new speed-adjusted file in **Project media**. Both the original and the new asset
   remain available for listening and comparison.

### Review the longer edit

1. Play the slowed clip and check verse three. In the demonstration, its start moves from 6.545
   seconds to 8.181 seconds. Spot-check a word near the beginning and again toward the end.
2. Extend or loop the landscape if the picture ends before the slowed audio. Use **Export** and **By
   time** to make a short proof near the end, then review it at normal player speed.

A constant offset and a growing drift have different causes. If the delay increases over time,
compare the new clip duration with the timing scale.

## Further reading

- [Mix, fade, clean up, and change speed](../montage/audio.md)
- [Retrieve and correct word-by-word timings](../coran/temps-des-mots.md)

**V4 reference** —
[MediaSpeedModal.svelte](../../../src/lib/components/modals/tools/MediaSpeedModal.svelte).

[Manual contents](../README.md)
