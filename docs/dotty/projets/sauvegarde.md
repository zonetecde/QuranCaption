# Back Up, Restore, or Find a Missing File

A JSON backup preserves project and batch data. Keep audio and video originals, images, and fonts
separately. If only a media file is missing, relink it in the project before considering a library
restore.

## Reference workflow in the English interface

### What does a Quran Caption backup include?

A library backup saves your projects and batches in a JSON file. The recordings, images and custom
fonts stay on disk. If you move only the JSON to another computer, the subtitles can appear on the
timeline while the recording is missing.

1. Open **Settings → Backups → Create a backup**. Save the JSON outside the application folder.
2. Copy the original video, audio, images, custom fonts and any style presets you need to your
   backup location.
3. To move one editable project with its local media, open its project card and choose **Actions →
   Export → Data with assets**. This creates a **.qc** package.

### Restore missing projects without replacing existing edits

Choose **Restore a backup** and select the JSON. Existing projects stay in the library. If the
application says everything is already present, importing the same backup again will not replace the
current edits.

### Recover a missing file

Use **Open projects folder** to check that data exists before reinstalling. Make a separate copy
before investigating. If a project opens with offline media, reconnect each file in Project media
and compare its duration to the timeline. Use **Re-download** only when the original remote source
is still available.

> Undo can reverse edits in the current session. It cannot restore a file deleted from disk.

## More information

- [Sort, search, duplicate, and move projects](../projets/bibliotheque.md)
- [Transfer from V3 or Minbar Caption](../demarrage/transfert.md)
- [Import, find, and replace media](../montage/medias.md)

**V4 reference points** —
[BackupSettings.svelte](../../../src/lib/components/settings/BackupSettings.svelte),
[ProjectAssetSection.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/assetsManager/ProjectAssetSection.svelte).

[Manual contents](../README.md)
