# Monitor Renders, Find and Publish the Result

Identify the correct export in the queue and distinguish a pending process from a failure. Check the
status before retrying. Verify the local file, account, metadata and selected visibility before
publishing. Removing an item from history and deleting the file are two separate decisions.

## Reference workflow in the English interface

### Cancel safely

Check the destination before rendering, especially when reusing a filename. Choose a separate output
file from the input recording. After cancellation, check the export status and the destination
before retrying. Keep original media and saved edits. For a finished video, open
[YouTube publishing](youtube.md) to draft the title and description from the rendered ranges.

### Track a render

Open **Exports Monitor → Queue** and select a job. Compare processed time, elapsed time and the
remaining estimate. Pause and resume a supported active render if you need resources. Canceling
loses the progress of that render.

Keep media in place while a queued or active job uses it. You can work on a different project. On
desktop, change **Export in parallel** in the monitor if you want to render one video at a time. On
Android keep Quran Caption open during **Capturing frames**. When the notification says the export
can run in the background, you can leave the app.

A single video takes priority over batch exports in the same window. On desktop, exporting a single
video pauses the batch, even with **Export in parallel** enabled. The batch resumes from the same
point when the individual videos finish, fail or are canceled. Any video you paused manually stays
paused. On mobile, the current file finishes before the individual video starts.

If the Android hardware encoder stops during an H.264 export, Quran Caption may restart the same job
once with a software encoder. Progress can return to zero and the second attempt can take longer.
Wait for the job to finish before starting another export.

### Reflect on an exported passage

If **QuranReflect** appears in the queue during a recitation export, open the invitation. Choose
**Whole surah**, **Verse range** or **Single verse** and write your reflection. Use **Save
privately** to keep a note on Quran.com or **Publish publicly** to send it to QuranReflect. Review
the public confirmation before continuing.

Sign in to Quran.com and grant the requested permission when saving or publishing. Use the
invitation’s **Do not show again** action to turn off future prompts. To turn them back on, open
**Settings → Connected accounts → Quran.com** and enable **Suggest a reflection after export**.

### Locate or clean up files

In **History**, search by file name or filter by status. Open the finished output and watch the
first and final seconds. **Remove from history** leaves the exported file on the device. **Delete
file** also removes it from disk. **Clear Cache** targets temporary export data.

For a failed job, open **Details**, read the error and check the media, available storage,
destination and encoder. Use **Open export log file** when available to inspect technical details.
If the export finished and the file was moved, find it at the new location.

### Publish on YouTube

For an eligible output, choose **Publish to YouTube**. Connect the intended channel in the browser.
Confirm the account, title, description, optional JPG or PNG thumbnail and visibility. Use **Insert
YouTube chapters** when a suitable list is available.

Check **Private**, **Unlisted** or **Public** before uploading. For **Schedule publication**, choose
**Private** and verify the date and time. Keep JPG or PNG thumbnails within 2 MB. If the upload
fails after rendering succeeded, use **Retry YouTube upload** to send the finished file again.

## More information

- [Keep a note or publish a reflection after export](../sortie/reflexion.md)
- [Publish a rendered video on YouTube](../sortie/youtube.md)
- [Export a complete video, a range or clips](../sortie/video.md)
- [Create and check YouTube chapters](../sortie/chapitres.md)

**V4 references** — [ExportMonitor.svelte](../../../src/lib/components/export/ExportMonitor.svelte),
[ExportDetails.svelte](../../../src/lib/components/export/ExportDetails.svelte),
[YouTubeUploadModal.svelte](../../../src/lib/components/export/YouTubeUploadModal.svelte),
[Android export retry](../../../src-tauri/src/render/export.rs).

[Manual contents](../README.md)
