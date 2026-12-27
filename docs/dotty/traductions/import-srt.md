# Import an SRT translation and check the matches

## Repetitions, formulas and new captions

Check each occurrence against its own time window. A repeated verse can have different SRT text on
each pass. A formula between recited passages separates the review sequence. A newly inserted
subtitle can start blank in the SRT edition. Read the corresponding cue and supply any missing text
before marking the passage reviewed.

Compare the same excerpt in the video and the SRT before importing. A recitation of the same surah
by another person will have different timings. Address timing differences and ambiguous matches
before correcting the translated words.

## Reference workflow in the English interface

### Match the subtitle file to the recording

Choose an SRT that follows the same edit of the recording. Create the timed Quran subtitles before
importing the translation.

1. Open a recitation project with timed Arabic subtitles. This example uses the first three verses
   of Al-Waqi’ah and an existing French SRT file made for the same recording and cut.
2. Compare a timestamp in the file with a boundary in the timeline before importing. In the example,
   the second verse begins at about three and a half seconds.

### Import the French edition

1. Open **Tools**, choose **Import SRT translation**, and select the SRT file. Choose **French** in
   the language picker, then select **Confirm**.
2. Check the number of project subtitles matched in the success message. The importer adds a
   translation edition named after the file and keeps the existing Arabic clip boundaries. Several
   cues can contribute text to one matched clip.

### Review the matched clips

1. Open **Translations**, switch the list to **All**, and find the imported edition. Compare the
   first French lines with the corresponding Arabic clips, then scrub around the boundary between
   the second and third verses.
2. Review any missing lines and any matches around long cues. Compare the timeline with the source
   file to identify timing differences. Use a distinct filename when testing a revised edition.
3. Open **Export** and make a short video proof to check readability. Choose **Subtitles** if you
   also need a separate timed text file.

A complete match count does not guarantee that each sentence is in the right place. Check the first
cue, an inner cut and the last cue.

## Further reading

- [Create a personal translation or import verses](../traductions/personnelles.md)
- [Split a translation manually, by recovery or with AI](../traductions/decoupage.md)

**V4 references** —
[SrtTranslationImportService.ts](../../../src/lib/services/translations/SrtTranslationImportService.ts).

[Manual contents](../README.md)
