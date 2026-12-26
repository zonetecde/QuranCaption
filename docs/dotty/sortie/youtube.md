# Publish a rendered video on YouTube

In the export monitor, open the completed file and check the audio, framing, final sentence, and
visible languages. Use the publishing action when available. Publishing sends the video and its
metadata to the selected service.

1. Confirm the Google account and destination channel in the authorization flow. If the session has
   expired, sign in again. A message saying the version does not configure OAuth means you should
   check whether this integration is available.
2. Review the title and description, including the default templates in settings. The V4 form
   accepts a title of 1 to 100 characters and a description of up to 5000 characters.
3. Compare the [chapters](chapitres.md) with the video actually rendered. If the beginning,
   silences, or exclusions have changed, recalculate the list. Check the selected JPG or PNG
   thumbnail.
4. Choose the visibility carefully. To schedule a publication, keep the video private until the
   scheduled date. Check the time before confirming.
5. Track progress until confirmation. If the connection was interrupted, check the status before
   trying again.

Publishing the video file, saving a Quran.com favorite, and [publishing a reflection](reflexion.md)
are three independent operations.

[Export tracking](suivi.md) and [names and preferences](../projets/reglages.md).

**V4 reference points** —
[YouTubeUploadModal.svelte](../../../src/lib/components/export/YouTubeUploadModal.svelte),
[ExportMonitor.svelte](../../../src/lib/components/export/ExportMonitor.svelte),
[ExportYtbChapters.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportYtbChapters.svelte),
[DefaultValuesSettings.svelte](../../../src/lib/components/settings/DefaultValuesSettings.svelte).

[Manual contents](../README.md)
