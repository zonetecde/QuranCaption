# Generate Hifz Memorization Repetitions

**Duplicate the project before generating.** In the V4 version reviewed, the app generates media and
replaces clips on the relevant subtitle and audio tracks in the working project. This operation may
also reset the segmentation context. Keep the original version even if a confirmation refers to a
new track.

## Prepare the Exercise

Open **Tools → Hifz Repetition** on the subtitled copy. Choose the unit: verse or subtitle. Check
the selected passages. If no usable audio is available, a silent track can be created. If the goal
is to repeat the recitation, correct the audio source first.

| Option                                      | Expected result                                                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard                                    | Each included block is repeated separately. An unchecked item plays once.                                                                         |
| Linked or cumulative                        | For example, play A, A+B, B, B+C. Set the size of linked groups, their repetitions, and those of individual blocks, including the first and last. |
| Full passage at the beginning or end        | Add continuous playback before or after the exercise. In linked mode, unchecked items reappear only in the enabled full-passage playback.         |
| Pause between repetitions or between blocks | Each value multiplies the block duration. For a 4 s block, a factor of 0.5 gives 2 s. Zero disables the pause.                                    |

## Check the Display

- Keep visual merges if the repetition type allows them. Choose whether the subtitle stays visible
  during the pause.
- Continuously stretching full subtitles across multiple repetitions excludes partial verses or
  verses split across multiple subtitles.
- Generate a short test and listen to the first repetition, a linked group, and the final passage.
  Check the video background duration and that the active word returns to the start of each cycle.

[Segmentation and range tools](outils.md) and [merges](conditions-fusion.md).

**V4 references** — [HifzHelper.ts](../../../src/lib/services/subtitles/HifzHelper.ts),
[HifzRepetitionModal.svelte](../../../src/lib/components/modals/tools/HifzRepetitionModal.svelte).

[Manual contents](../README.md)
