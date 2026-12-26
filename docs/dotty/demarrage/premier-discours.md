# Subtitle a lesson, khutba, or supplication

Place the recording, then transcribe an ordinary sentence. Structure a Quranic quotation separately
to preserve its reference and translation. Series of du‘as and Arabic lessons are also possible
without forcing recitation segmentation.

## Reference workflow in the English interface

### Create the speech project

Choose **New project → Speech / video**. Enter a project name and speaker, select a frame shape and
choose **Create project**. Import the talk and add its video and audio to the timeline. Check that
the voice lines up with the picture before typing.

### Caption a sentence by hand

1. Open **Subtitles**. Play the first sentence and pause at its end. In **Transcript**, type the
   words you heard. Use **Insert verse** for a recited passage or **Insert quotation** for reported
   speech.
2. Choose **Add subtitle**. Check the first and last word against the waveform. The next passage can
   start at the previous end. Adjust its start if the speaker leaves a long pause.
3. Select an existing subtitle to correct it. For a long sermon use **Automatic transcription**
   before manual cleanup. A replacement can affect all existing subtitles.

### Teach the distinction between speech and quotation

For a khutbah, verify the wording and reference of each cited verse. For a lesson, keep the
teacher’s explanation outside the verse block. For a du’a, leave ordinary supplication as speech
unless you have verified a quotation.

In **Translations**, add your listener’s language and choose an associated Quran edition where
available. Translate the speaker’s explanation separately. In **Style**, set ordinary subtitles
first, then select the Quran and quotation targets and give each a restrained visual distinction.

### Check and deliver

Play across the change from speech to recitation and back. Check the translation does not repeat the
verse or omit the words after it. Use **Export → Video → By time** for the selected excerpt. Preview
the range, export it and replay the MP4 with sound.

## For more information

- [Transcribe, correct, and time a speech](../discours/transcrire.md)
- [Insert an oral quotation or Quranic reference](../discours/citations.md)
- [Translate a lesson and its cited verses](../discours/traduire.md)

**V4 reference** —
[TranscriptComposer.svelte](../../../src/lib/components/projectEditor/tabs/speechSubtitles/TranscriptComposer.svelte).

[Manual contents](../README.md)
