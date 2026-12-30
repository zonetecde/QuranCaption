# Export a full video, a range, or excerpts

Identify the required file and the duration to keep. Choose the range and any exclusions, check the
frame, and set the quality, frame rate, and encoding. To isolate a phrase, start with a short test
and listen to both joins. A saved project remains editable; the rendered file is for distribution.

## Reference workflow in the English interface

### Export the whole video, selected verses or a time range

1. Choose **Export → Video**. With **By verse**, set each boundary to a whole verse or a special
   phrase. For example, start at Basmala and end at Amin to include both. With **By time**, enter
   start and end or use the cursor controls. **Reset** clears the range choice.
2. In **By time**, use **Add skip range** to omit a section inside the selection. Compare the marked
   time with **Output**. To restore a section, right-click its hatched area and choose **Remove
   skip**.
3. Choose **Play selection**. Check starts, ends and every join. **Fit all** changes the timeline
   view. It does not change the video dimensions.

### Keep recitation only

**Export only recitation** retains recitation, Basmala, Isti’adha and Amin. It can skip takbirs,
taslim, other non-Quran parts and long silences. Increase the cut margin in milliseconds if an
ending is clipped. Raise the minimum silence to leave more natural pauses intact.

### Make several excerpts by meaning

For a recitation with verse subtitles, open **Export → Video → By meaning** and choose **Generate
meaning ranges**. In the dialog choose **Community AI**, **Personal key** or **Copy and paste**. Set
**Max duration (seconds)** as a target. Turn on **Include all verses** to ask for each verse once.
Leave it off to allow focused excerpts that skip verses. Check the resulting ranges for omitted
verses and duration warnings.

For a talk with speech subtitles, choose **By meaning → Suggest excerpts** to open the **AI excerpt
assistant**. Choose an AI connection method, set **Maximum excerpt duration (seconds)** and
optionally describe the subject you want. The assistant looks for excerpts with enough context to
stand alone. Read the suggestions and choose **Use these suggestions** to add them to the range
list. Leave **File Name** empty to use each speech excerpt's title as its filename.

Select a range to preview it. With a single recitation range selected, use the verse slider below
the cards to adjust the first or last verse. Use Ctrl/Cmd-click or tap the cards on a compact screen
to select several for separate videos. If the transcript or source changes, generate fresh
suggestions. Use **By time** to mark your own excerpt.

### Export one file per verse or subtitle

In **Export → Video → Advanced Settings**, choose **Export one video per verse** to keep consecutive
parts of each verse together. Repeated recitations get separate files. For **Basmala**, **Amin**, or
individual parts of a verse, choose **Export one video per subtitle** instead. This option also
works for speech. Each video includes its translations.

Turn both options off to export a single video. Check the file count in **Export summary**. Only the
selected range is exported. Skipped sections and empty files are omitted.

Dashed lines mark file boundaries and orange stripes mark skipped sections.

### Choose picture quality

Start with **Project resolution** and a frame rate matching the recording. A larger frame or higher
frame rate needs more processing. A 1080p sample is useful before a longer high-resolution render.
Available combinations depend on the device.

Under **Advanced Settings**, choose **H.264 / AVC MP4** for broad compatibility or **H.265 / HEVC
MP4** when your destination supports it. On Windows the app checks the codec, resolution and frame
rate before offering a named GPU. **Auto (GPU preferred)** can fall back to CPU. An explicit GPU
choice requires a supported combination. If it becomes unavailable, select **Auto** or **CPU
(software)**, or reduce the resolution or frame rate.

In **Target bitrate (Mbps)**, enter 0 for automatic rate control. A higher manual bitrate can keep
more detail and increase the file size. With software encoding and automatic bitrate, a lower CRF
usually favors quality. **Speed** adjusts the encoding effort. **Keyframes (s)** sets the interval
between independent video frames used when seeking in the exported file. Compare short exports of a
moving section and check the codec, file count and duration in **Export summary**.

### Background, names and warnings

A random background folder can supply a still or looping video in place of video tracks for this
export. Check directly contained files first. For an overlay with transparency see the formats
guide. The optional **Quran Caption card** adds a three-second card at the start or end.

Enter **File Name** without an extension or leave it empty to use your default. In **Save to**, pick
a shortcut, use **Choose another folder…**, or type a folder name. A new folder is created on export
under Quran Caption / exports on desktop or Download on Android. On desktop you can also paste a
full path. Clear the field to restore the default destination. If a file already exists choose
**Keep both** to preserve it. Use **Review** to check low-confidence passages, missing words and
translation alerts. Choose **Export anyway without reviewing** only after you have checked which
warnings will remain. Choose **Export Video** when ready.

## Further reading

- [Create several excerpts by meaning without cutting the project](../sortie/extraits.md)
- [Export subtitles, data, images, thumbnails or projects](../sortie/formats.md)
- [Keep the recitation and handle prayer pauses](../sortie/tarawih.md)
- [Monitor renders, find and publish the result](../sortie/suivi.md)

**V4 reference points** —
[ExportVideo.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportVideo.svelte),
[ExportPreview.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportPreview.svelte),
[VerseRangeSlider.svelte](../../../src/lib/components/projectEditor/tabs/export/VerseRangeSlider.svelte),
[MeaningExportModal.svelte](../../../src/lib/components/modals/tools/MeaningExportModal.svelte).

[Manual contents](../README.md)
