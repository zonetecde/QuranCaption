# Export subtitles, data, images, thumbnails, or projects

Distinguish between reusable text tracks, video with the appearance already applied, still images,
and the working document. SRT and WebVTT do not preserve 3D styling. To edit the project elsewhere,
check which media and fonts are needed.

## Reference workflow in the English interface

### SRT, WebVTT, and word data

In **Export → Subtitles**, choose **SRT** for common subtitle players or **WebVTT** for web
playback. Choose **Arabic Text** for a recitation or **Transcription** for a talk, and select any
translation editions to include. Turn on verse numbers where offered. Check the preview and choose
**Export Subtitles**.

Use **Simple text** for Quran Arabic when the destination does not have the selected Quran page
font. The page font options use font-specific glyphs. Enable Arabic verse parentheses if you want to
set quotations apart in the exported text. Subtitle files carry text and timing. To keep the visual
design, export the rendered video. For structured data, **Project Data → Export Subtitles JSON**
saves Quran word-level data or speech segments, portions, translations, and timings.

### Transparent video

In **Video → Advanced Settings**, enable **Export without background**. Select **MOV (ProRes 4444
alpha)** or **WEBM (VP9 alpha)** where supported. Test by placing the file above a colored clip in
the receiving editor. The iOS renderer supports MP4 video, so use a supported desktop or Android
device for these transparent formats.

### Images and thumbnails

Under **Images**, select a range and check the file count. Choose **Export images** for a separate
PNG with background for each subtitle. A split verse produces multiple images. The **Images** option
is unavailable on Android.

In a recitation project, open **Thumbnail** and choose a template or **Blank canvas**. Check the
surah, reciter, and translation language before **Open Quran Thumbnails**. The browser opens an
external service with the selected project details.

### YouTube chapters

In a recitation project, choose **YouTube Chapters**. Group by surah, verse, hizb, juz, or rubʿ.
Insert fields into the text format and choose a translation if you include verse text. For YouTube
to detect chapters, make sure there are at least three timestamps, starting at zero, and that each
chapter is at least ten seconds long. Copy or export the list.

### Editable project

Use **Project Data → Export Project Data** for a standalone JSON of the edit, or **Export Project
Package** for a .qc package. Check the media, linked images, and fonts list to see what the package
includes. Review file names, URLs, and project text before sharing. A JSON alone cannot include your
original footage.

## Learn more

- [Create subtitles with an alpha channel](../sortie/transparence.md)
- [Create and check YouTube chapters](../sortie/chapitres.md)
- [Back up, restore, or find a missing file](../projets/sauvegarde.md)

**V4 references** —
[ExportSubtitles.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportSubtitles.svelte),
[ExportImages.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportImages.svelte),
[ExportProjectData.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportProjectData.svelte).

[Manual contents](../README.md)
