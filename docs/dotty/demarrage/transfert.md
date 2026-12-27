# Transfer from V3 or Minbar Caption

Close the old editor after saving. Keep the source media in place. Compare a sample project in both
versions, including quotations, translations, the background and fonts. Read the transfer report
before trying again.

## Reference workflow in the English interface

### Transfer local projects

1. Close the old editor after saving. Keep recordings, fonts, images and video files in place. Both
   versions can refer to the same media.
2. On **Welcome to Quran Caption 4**, check the sources and counts. Choose **30 most recently
   edited**, **All projects** or **Skip thumbnails for now**. This only changes preview generation.
3. Choose **Transfer all projects**. To pause, choose **Stop after this project**. Return via
   **Settings → Help & about → Transfer older projects** if you closed the prompt.
4. If discovery misses a library, use **Choose V3 JSON or ZIP backup instead** with an older Quran
   Caption backup. Use the detected Minbar source for speeches. On desktop, local projects can keep
   pointing to the existing media files.

### Find local Minbar Studio and Minbar Caption presets

During the initial settings import on desktop, Quran Caption also looks for compatible local video
style presets in Minbar Studio and Minbar Caption. Keep those applications’ data folders available
and check **My presets** in a speech project. Minbar preferences stay separate. Mobile does not scan
the desktop folders. Retrying a project transfer does not repeat a completed
[settings import](../../../src/lib/services/project/migration/settings.ts).

### Read the transfer summary

In **Transfer summary**, look for items marked **To check** and expand their details. Look for
missing media, uncertain references and projects copied outside a batch. For **Failed**, fix the
file or access problem and choose **Retry**. **Already transferred** prevents duplicates. If the
original changed, **Create another copy** lets you compare the revisions.

### Check one sample of each kind

Play a passage with translations and one containing a quotation. Check text size, word timing, name
overlays, preset fonts and the end of the video. Reconnect missing files with **Relocate**. Check
accounts and preferences after transfer. Use the new shortcut list for V4.

If you skipped previews, open **Settings → Help & about** and choose **Generate missing
thumbnails**. Return to the library to see the new thumbnails.

If a preset transferred from V3 lost its background, look for **Fix presets** in **Settings → Help &
about**. This option appears when Quran Caption can recover an affected background from your
original V3 settings.

> Transfer leaves the original projects in place. Moving or deleting shared media can still break
> both versions. Back up the media separately.

## Further reading

- [Back up, restore or find a missing file](../projets/sauvegarde.md)
- [Sort, search, duplicate and move projects](../projets/bibliotheque.md)

**V4 reference** —
[LegacyMigration.svelte](../../../src/lib/components/home/LegacyMigration.svelte).

[Manual contents](../README.md)
