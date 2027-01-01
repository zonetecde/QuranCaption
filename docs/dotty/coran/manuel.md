# Set manual subtitles and correct a reference

Choose the correct reading before selecting the surah, verse, and words. Listen to both boundaries.
Reopen the Quran selection to correct the text, and reserve predefined passages for the
introductions they match. Check the following verse after making a correction.

## Reference workflow in the English interface

### Select the Quran reading and words for a subtitle

Open **Subtitles**. You can play the recording and preview the video before choosing a method.
Choose **Add subtitles manually** if prompted. Set the reading beside the surah and verse selectors.
The list offers Hafs, Warsh, Qaloon, Shouba, Doori, Soosi, Bazzi and Qumbul. Changing it updates the
project reading and its font, while keeping any reading overrides on individual subtitles. Wait for
the reading resources to load before selecting words.

1. Select the surah and verse. Seek to the first sound and choose **Set start**. Drag across the
   words being recited or choose **Full verse**.
2. Play to the end of the phrase. Choose **Add subtitle** or use the shortcut shown next to it. When
   there is a pause, set a fresh start for the next phrase.
3. Play the new clip. If the reciter repeats a word, select that word again for the next interval.
   If the editor displays an overwrite warning, move the proposed boundaries before adding a
   separate subtitle.

### Fix an existing passage

Select the row in **List** to open **Edit subtitle**. Correct the verse or word range and choose
**Save changes**. To change only the timing, adjust the clip edges on the timeline. Recheck the
associated translations after changing the Arabic range. Search by text or verse to find later
repetitions.

Use **Display** for reading aids and **Show translations in list** for context. Use **Mark
subtitle** to bookmark a passage, then select **Marked** in the list. Open **Review** for pending
verification. Use **Follow playhead** to keep the current phrase in view as you listen. The list can
follow playback while you edit another subtitle.

Choose **Tools → Check subtitles → Missing words or verses** to mark both subtitles around each gap
in red. This runs the same check as automatic segmentation on the current subtitles. It leaves the
text and timings unchanged.

Use **Tools → Guided review** to check flagged passages in sequence. On mobile, when no clip is
selected, tap **Review** beside the remaining count to start directly. The **Inspector** button
returns when you select a clip to edit or finish the review. Listen with **Loop passage** enabled,
then correct the words or timing if needed. Press **Enter** or choose **Confirm and continue** to
save the selected words and accept the current issue together. If another issue remains on the same
clip, check it separately. Verified clips leave the **Review** list and remain visible under
**All**.

For a special phrase such as **Amin**, confirm to keep it. To replace it, pick another phrase from
the top menu or choose **Quran** and select the words before confirming.

To clear a project’s caption track, use **Tools → Remove All Subtitles** and review the
confirmation. The command requires an unlocked track and can be undone.

### Add an introduction

If the recording already includes an opening formula, choose **Basmala** beside **Full verse** on
desktop or Android. Confirm the selected phrase or pick another one before confirming. To add the
recited audio too, open **Tools → Insert at project start**. Choose a formula or **Both**, then
choose a reciter and listen before adding. Set optional pauses in seconds and choose **Add at the
beginning**. Existing audio, video and subtitles move together.

### Save a verse to Quran.com

Connect your account under **Settings → Connected accounts → Quran.com**. Right-click a Quran verse
on the timeline and choose **Bookmark**. Select one or more Quran.com collections, or choose **New
collection**. Select **Save changes**. For a reminder inside the project, use **Mark subtitle** and
return through the **Marked** filter.

## Further reading

- [Add the istiʿādha or basmala before the recitation](../coran/introduction.md)
- [Verify readings, references, and aligned words](../coran/lectures.md)
- [Retrieve and correct word-by-word timings](../coran/temps-des-mots.md)
- [Choose between splitting, merging, and linking words](../coran/decouper-ou-fusionner.md)

**V4 reference points** —
[RecitationIntroModal.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/modal/RecitationIntroModal.svelte),
[BookmarkVerseModal.svelte](../../../src/lib/components/modals/BookmarkVerseModal.svelte),
[SubtitleTransport.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/SubtitleTransport.svelte).

[Manual contents](../README.md)
