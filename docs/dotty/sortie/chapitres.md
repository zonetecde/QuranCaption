# Produce and Check YouTube Chapters

Generate the list from the final cut. Check timestamps from the beginning of the rendered file,
including introductions and exclusions. Review every title and check the last chapter before copying
the list.

## Reference workflow in the English interface

### Base the chapters on the finished cut

Prepare a Quran recitation project and set the exact output range. Include any opening material that
will appear in the final video.

1. Open **Export** in a recitation project and set the same range, exclusions, and introduction used
   for the video that will accompany the chapters.
2. Open **YouTube Chapters**. Choose **Chapter per Verse** to find exact verse entry points. For a
   longer recitation, try **Chapter per Surah**, **Chapter per Hizb**, **Chapter per Juz**, or
   **Chapter per Rubʿ** to group the list by meaningful sections.

### Format short chapter titles

1. Start **Text format** with the timestamp field, then add a short chapter title. Insert the surah
   transliteration, surah number, and verse number from the available fields to reproduce the
   example.
2. Insert the verse translation field if you want to use it in the title, and pick a translation
   edition from the selector that appears. Keep the final wording concise.
3. Match **Export only recitation** to your video if you removed pauses through that filter. Skipped
   portions change the positions of chapters in the exported timeline.

### Check spacing and save the list

1. Edit the generated list to keep at least three useful entries, starting at 0:00, with each
   chapter lasting at least ten seconds. The tutorial keeps entries at 0:00, 0:12, and 0:26.
2. Use **Copy** to transfer the text to a video description or **Export YouTube Chapters** to save a
   text file. Verify each timestamp against the actual video and regenerate the list if the edit
   changes.

Compare the last marker with the finished file. If it has drifted, regenerate the list with the same
cuts and opening duration.

## For more information

- [Export a full video, a range, or excerpts](../sortie/video.md)
- [Monitor renders, find and publish the result](../sortie/suivi.md)

**V4 reference** —
[ExportYtbChapters.svelte](../../../src/lib/components/projectEditor/tabs/export/ExportYtbChapters.svelte).

[Manual contents](../README.md)
