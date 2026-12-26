# Transcribe, correct, and time a speech recording

Distinguish audio recognition from text correction. Choose the audible source and spoken language,
then check proper names, numbers, sentence beginnings, and pauses. A corrected transcript may
require retiming the words.

## Reference workflow in the English interface

### Configure transcription

Open **Settings → AI & transcription → Transcription keys**. Enter a key for Groq or ElevenLabs. In
ElevenLabs, enable **Speech to Text** when creating the key. The selected provider receives your
audio. Configure a separate text AI key only if you plan to use the **Personal key** route for later
editing or translation.

### Generate timed segments

1. In a Speech project, add the recording to the timeline. Open **Subtitles → Inspector → Automatic
   transcription**. Check **Timeline audio clip**, **Provider** and **Model**. Enter the spoken
   language code, or leave it empty for automatic detection.
2. For a long talk, choose **Send audio in batches**. Set a whole number between 30 and 600 seconds.
   Reduce it if the file exceeds a provider limit.
3. Choose maximum words and duration per segment. Padding before and after uses available silence in
   milliseconds. It cannot separate two captions that already share a boundary.
4. Choose **Transcribe and add subtitles**. If subtitles already exist, read the replacement
   warning. Leave the source clip and subtitles as they are until the job finishes. Play a phrase
   near each end once the new rows appear.

### Add or correct a segment by hand

1. In **Subtitles**, move the playhead to the end of one spoken phrase. Type the words under
   **Transcript**, then choose **Add subtitle**. The segment begins at the previous end unless you
   set a different start. For a pause, place the playhead at the next phrase’s first sound and mark
   a new start before setting its end.
2. To edit a segment, find it in **Subtitles** by searching for words you recognize. Select the row
   to seek to it and open its transcript. Use the player controls to listen. Edit the text and
   choose **Save changes**. Use **Source transcript** to select a timed range by dragging or
   choosing the first and last words when a source transcript exists.
3. If transcription flagged a passage, open **Tools → Check subtitles** and choose **Next Segment**.
   Check the highlighted position in the list or source transcript, and listen before resolving the
   warning.

### Adjust speech word timings

Open a speech segment for editing and choose **Word timings** below the text. Play the segment and
mark the end of each spoken word. Fine-tune the boundaries on the waveform and choose **Save
timings**. Use this after changing phrasing if a word-by-word effect or a split no longer follows
the voice.

### Correct before rearranging

**Transcription** in the Inspector lists four steps. After **Automatic transcription**, open
**Correct transcription errors**. Enable **Convert phonetic Arabic to Arabic text** when the
transcript spells Arabic sentences phonetically. Select an AI connection method, then review the
suggestions. Use **Listen** to compare each proposal with the recording, select the fixes you want
and apply them. For a flagged reconstruction, edit the suggested text if needed and choose **Confirm
correction** only after listening.

Open **Rearrange subtitles by meaning** to suggest new boundaries. Compare the affected sentences
before and after. Reliable word timings are required, and clips with custom styling or visual merges
can be skipped. Play across the new joins, then move to **Detect quotes and Quran verses**.

## Further reading

- [Correct a transcript, then rearrange the sentences](../discours/correction.md)
- [Complete example of a sentence with speech, a verse, and commentary](../discours/phrase-mixte.md)
- [Insert an oral quotation or a Quran reference](../discours/citations.md)
- [Translate a lesson and its quoted verses](../discours/traduire.md)

**V4 reference points** —
[SpeechToTextModal.svelte](../../../src/lib/components/modals/tools/SpeechToTextModal.svelte),
[CorrectTranscriptionModal.svelte](../../../src/lib/components/modals/tools/CorrectTranscriptionModal.svelte),
[RearrangeSubtitlesModal.svelte](../../../src/lib/components/modals/tools/RearrangeSubtitlesModal.svelte).

[Manual contents](../README.md)
