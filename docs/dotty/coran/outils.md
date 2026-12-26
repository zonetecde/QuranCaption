# Shift, crop by ayah, and prepare a Hifz repetition

A constant offset can be corrected by shifting. An offset that increases suggests checking the speed
or source. When extracting a range, distinguish editing the timeline from simply selecting a range
for export. Test memorization repetition on one ayah before extending it.

## Reference workflow in the English interface

### Fix subtitle timing or crop to a range of ayahs

Choose **Shift All Subtitles**. If captions appear half a second early, shift forward by 0.5
seconds. Use **Apply from time (seconds)** or **Use playhead** when only later captions drift.
Earlier starts stay fixed. A backward shift cannot move a start before zero.

**Select Ayah Range** keeps the chosen first and last ayahs. **Crop to Ayah Range** also removes
outside timeline elements and trims media. To deliver a short excerpt while retaining the whole
edit, use the export range instead.

### Make a reusable source

Use **Asset Trimmer** to choose audio or video, specify valid start and end times, and select **Trim
Asset**. The shorter file appears in the project alongside the original.

**Change media speed** creates a new file. Zero is normal, −3 is three times slower, and +3 is three
times faster. A selected clip changes duration. Choose **Adapt subtitles to the new audio duration**
if the captions follow that recording. Preview playback speed alone is useful for listening without
editing the file.

### Build a memorization exercise

1. Duplicate your project first. Generating repetitions replaces the subtitle and audio clips in the
   working project. In the copy, open **Tools → Hifz Repetition**. Choose **Repeat each verse** or
   **Repeat each subtitle**, then choose **Standard repetition** and set **Repeat count**.
2. For connected practice, choose **Linked / cumulative**. Set **Linked size** to two to practice
   pairs such as verse one plus two and verse two plus three. Set the **Individual block repeats**,
   **First / last**, **Linked repeats**, and any full passes. Tick the subtitles you want to
   practice.
3. Set the pauses between repeats and blocks as multiples of the block duration. A value of 0.5 adds
   a pause half as long as that block. Use **Keep subtitles visible during pause intervals** to
   decide whether the text stays on screen while the learner repeats it.
4. Choose **Generate Hifz** and check the new sequence. The tool uses the source audio to generate
   the repeated recording. It can generate a silent track when there is no audio. Listen through a
   join and extend the picture coverage if it ends before the exercise.

Use **Keep visual merges** to repeat compatible display groups together. **Stretch complete
subtitles across repeated cycles** keeps a complete subtitle on screen through its repetitions.
Partial and split verses retain their separate boundaries.

## Other Tools menu commands

If a waveform is missing or outdated, check the source and track display, then try regenerating
waveforms. This command does not retime words. For an audio-level issue, check the selected track
before normalization. To start over, distinguish deleting all subtitles from simply hiding their
layer. Check the confirmation and the translations to keep on a copy.

Commands differ between recitation and speech. Consult the
[Tools menu](../../../src/lib/components/shell/TitleBarTools.svelte) if unsure which project type is
expected.

## Further reading

- [Generate Hifz memorization repetitions](../coran/hifz.md)
- [Retrieve and correct word-by-word timings](../coran/temps-des-mots.md)
- [Export a full video, a range, or excerpts](../sortie/video.md)

**V4 references** —
[ShiftSubtitlesModal.svelte](../../../src/lib/components/modals/tools/ShiftSubtitlesModal.svelte),
[VerseRangeCropModal.svelte](../../../src/lib/components/modals/tools/VerseRangeCropModal.svelte),
[HifzRepetitionModal.svelte](../../../src/lib/components/modals/tools/HifzRepetitionModal.svelte).

[Manual contents](../README.md)
