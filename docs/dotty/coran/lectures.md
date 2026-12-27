# Check readings, references, and aligned words

A different word may be due to the reading or the segmentation. Compare the reference and the
original audio before changing the reading. A mushaf layout and the text used for alignment serve
different purposes. Never reconstruct a Quranic variant from memory.

## Lifta Black and Minimal Quran

In **Style**, target **Arabic** and choose the **Hafs** reading under **Quran → Riwayah**. Choose
**Lifta Black** as the font. This font requires **Minimal Quran**, so its Mushaf selection is locked
while it is active. To change the Mushaf, choose a different Arabic font first. Check local font
overrides on selected clips. Switching away from the global Lifta Black font restores Uthmani before
the new font's own requirements apply.

[Font selection](../../../src/lib/services/styles/StyleMutationService.ts) and
[effective Mushaf](../../../src/lib/classes/styles/StylesData.svelte.ts).

## Reference workflow in the English interface

### Match the project’s reading

Identify the reciter’s reading from the recording or its source. Use two copies if you want to
compare texts.

1. Check the reading specified for your audio. In **Subtitles**, use the selector next to the surah
   and verse controls, then choose the corresponding transmission. The app may need to load the
   relevant reading resources.
2. On a test copy, compare Hafs and Warsh in verse five of Al-Waqi’ah. The Warsh selection changes
   the displayed words and their grouping. Use a matching Warsh recording when you produce a video
   in that reading.

### Check the reference and the words

1. Select an existing subtitle under the correct reading and compare the highlighted passage with
   what the reciter says. For a split verse, check each portion separately.
2. Open **Subtitles → Tools → Word timings → Local word timing**. Read the note about Hafs
   references for other readings. Several reference units can correspond to one spoken word, so
   check the editable intervals against the recording.

### Verify with the original recording

1. Select the caption and choose **Edit word timings**, then use **Play word** to hear a single
   interval. Correct drift by dragging a waveform boundary. Listen more slowly when a consonant or
   long vowel is difficult to place.
2. Verify the edition and any translation links after changing readings. Play the sample at normal
   speed with an Arabic word-by-word effect, then check an exported excerpt through an internal word
   boundary and the transition to the next caption.

Local alignment uses Hafs references. Verify the spoken result in the selected reading before
changing a boundary.

## Further reading

- [Add subtitles manually and correct a reference](../coran/manuel.md)
- [Segment automatically locally or in the cloud](../coran/segmentation.md)

**V4 references** —
[SubtitlesEditorSettings.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesEditorSettings.svelte),
[LocalWordTimingSetup.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/LocalWordTimingSetup.svelte).

[Manual contents](../README.md)
