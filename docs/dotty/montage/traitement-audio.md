# Clean the Voice and Control the Audio Source

Start with an audio track containing the clip to process. Listen to the same section with the
sources isolated. An echo caused by two identical tracks can be resolved by muting one source before
adding an effect. Keep a clean copy for segmentation and corrections.

| Symptom or goal                 | Treatment to try                              | Check                                                        |
| ------------------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| Steady hiss                     | Noise reduction, noise strength and threshold | Syllable endings and breaths still sound natural.            |
| Unwanted bass, indistinct voice | Clarity, low-cut frequency and presence       | Articulation is clearer without harsh sibilants.             |
| Short voice repetition          | Echo, delay and amount                        | Repetitions do not mask the next word.                       |
| Sense of space                  | Reverb, room size and amount                  | Pauses remain distinct.                                      |
| Uneven levels between sources   | Check volumes, then available normalization   | Compare loud and soft sections at the same listening volume. |

Use **Preview 10 seconds** before applying an effect. Compare the untreated sound at the same point,
then stop the preview. When applied, a processed WAV is added to the project resources and becomes
the source for the selected clip. Check the transition with the neighboring clip and keep the
original for other edits.

To create only a shorter file, use the media trimming tool and its boundaries. To change the
recitation playback speed, see [speed and subtitles](vitesse.md). For a voice over background audio,
see [audio mixing](audio.md).

**V4 references** —
[AudioEffectsModal.svelte](../../../src/lib/components/modals/tools/AudioEffectsModal.svelte),
[AudioCutterModal.svelte](../../../src/lib/components/modals/tools/AudioCutterModal.svelte).

[Manual contents](../README.md)
