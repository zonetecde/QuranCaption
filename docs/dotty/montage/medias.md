# Import, find and replace media

Distinguish between a file in the library, its use on the timeline, and its availability on disk. A
completed download does not prove that a clip covers the playhead. Check the duration and usage
rights of selected media before publishing.

## Reference workflow in the English interface

### Import files

On a phone in portrait mode, **Editor** shows the preview, timeline and tool panel together. Drag
the handles above and below the timeline to resize the panels. In **Media**, tap **Local files**,
**Recitation** (recitation projects only) or **Stock**. Recitation and Stock each open their own
picker. After a successful download, the picker closes and the file appears at the top of **Media**.
Use the search icon to filter project files. Tap **+** beside a file or hold and drag it onto a
track.

Choose **Track** to add video or audio tracks, **Transitions** for effects or **Text** for text
templates and free subtitle tracks. The source and translation rows are omitted from this timeline.
They remain visible in the preview when enabled.

1. Open **Video editor → Import media** and choose a video, audio file, or image. You can also drag
   a file into the desktop editor. Check the proposed destination before dropping it.
2. If a video contains the recitation, keep **Video & Audio**. Choose **Audio Only** for a separate
   voice track or **Video Only** for a silent background.
3. Wait for the analysis to finish. Choose **Add to Timeline** or drag the item to the intended
   track. Ctrl-click the add action to insert at the playhead if there is space.
4. When adding a still to an empty video track, the app may offer to use it as the background for
   the entire video. Choose **Yes** for a full-length background or **No** for a regular clip you
   can trim.

| Option | Details                             |
| ------ | ----------------------------------- |
| Video  | MP4, AVI, MOV, MKV, FLV, WebM       |
| Audio  | MP3, AAC, OGG, FLAC, M4A, Opus, WAV |
| Images | PNG, JPG, JPEG, GIF, BMP, WebP      |

The app uses these extensions to recognize source files. Playback also depends on the codec inside
the file and what the device can decode.

### Download a recitation

Open **Quran recitation** in the media panel. Choose a source, recitation, and surah. For
**Listen2Quran**, choose a chapter with timing data. Set **From Ayah** and **To Ayah** to download
part of that chapter. For example, enter 1 and 4 to use just the first four ayahs.

In **Quranic Universal Audio**, **Audio + subtitles** lists recordings with built-in subtitles
first. The same search also shows audio-only recordings below a divider. Selecting one switches the
download to **Audio only**.

Choose **Download audio**. Use **Add to Timeline** in **Project media** to insert the recording and
apply its timing data. Review any prompt about replacing existing subtitles before proceeding. Play
the first caption to check that it starts with the downloaded audio.

If timings are unavailable for a recording, choose **Audio only**. Place the audio on the timeline
and use **Subtitles → Auto-segment** or mark the passages by hand. Timings from another reciter or
take can drift even when the words match.

### Stock media and links

In **Stock Media**, choose Pinterest, Pexels, or Pixabay and search for a subject such as mountains.
Open the filters to narrow results by media type, orientation, video duration, or resolution where
available. To save a candidate for later, bookmark it and open **Favorites** for the selected
provider. Preview and download only media you can use in your video.

Use **From link** for a supported public URL. Set the media type, quality, and optional start and
end. For example, 01:10 to 01:35 extracts 25 seconds. **Cleaner video cuts** re-encodes the video
and takes longer. A download stays in Project media until you place it.

### Manage or replace a file

Filter **All**, **Videos**, **Audio**, or **Images**, or search by name. Open an item’s menu to
**Trim**, **Relocate**, **Re-download**, or **Open Directory** where available. To remove one
occurrence from the edit, select that timeline clip. In **Project media**, **Remove Asset** can also
offer **Also delete file from computer**. Leave it unchecked to keep the source file.

## Further reading

- [Tracks, editing, trimming, loops, and links](../montage/timeline.md)
- [Save, restore, or find a missing file](../projets/sauvegarde.md)

**V4 references** —
[AssetsManager.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/assetsManager/AssetsManager.svelte),
[StockMediaLibrary.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/assetsManager/StockMediaLibrary.svelte),
[DownloadFromQuranicUniversalAudioSection.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/assetsManager/DownloadFromQuranicUniversalAudioSection.svelte).

[Manual contents](../README.md)
