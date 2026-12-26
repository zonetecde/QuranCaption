# Suggesting splits by meaning

Start with a timed passage that exceeds the length limit. Check the order and exact coverage of the
proposed words. Splits follow the boundaries of the existing text. Then review the translation of
the new segments and distinguish this operation from exporting multiple clips.

## Reference workflow in the English interface

### Choose an eligible passage

Work on a copy with word timings. Choose a verse long enough to exceed your limit so it can be
split.

1. Start with a long timed subtitle. The example uses the eighth verse of Al-Waqi’ah, where the
   introduction to the people of the right is followed by a question.
2. Open **Subtitles → Tools → Split by meaning**. Set **Max words per segment** to three and inspect
   **Resulting chunks**. The assistant considers captions above the limit and skips clips with
   incomplete word timestamps.

### Validate the suggested boundaries

1. Choose your connection method. For **Copy and paste**, use **Prepare prompts** and **Copy
   prompt**, then send the complete request to your chosen AI chat. The request asks for ending
   indexes in the existing Arabic words.
2. Paste the full reply into the assistant and choose **Check reply and continue**. If an error
   appears, choose **Copy retry prompt** and replace the affected response. The app applies the
   split after checking the final reply.
3. Compare the resulting boundaries with the recording. The example should end the first clip after
   the second word and begin the question in the next clip.

### Review both Arabic and English

1. Play through the split at normal speed. Confirm that the opening clause is readable and the
   question appears with its first spoken word. Undo or adjust the split if it interrupts the
   reciter’s phrase.
2. Open **Translations** and review each new portion. Keep the English as one visual group if a
   shared line is easier to read, or trim separate portions when the meanings are distinct.

If the sentence still feels incomplete, move the break to a better word boundary. Listen across it
and check the translation on both sides.

## Further reading

- [Split at stopping signs and by length](../coran/waqf.md)
- [Distribute a translation manually, by recovery, or with AI](../traductions/decoupage.md)
- [Export a full video, a range, or clips](../sortie/video.md)

**V4 reference** —
[AiSubtitleSplitModal.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/modal/AiSubtitleSplitModal.svelte).

[Manual contents](../README.md)
