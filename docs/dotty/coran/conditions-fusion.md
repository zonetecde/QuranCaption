# Why is the visual merge missing or rejected?

A visual merge makes several subtitles read as a single unit on the selected track. Clip timings
remain independent. To keep a complete translation across two Arabic fragments, use the merge
junction on the desired translation track.

## Checks in order

1. Enable **Visual merge**, enlarge the timeline, and check the target line. A selection must
   contain at least two distinct, consecutive clips, with no omitted passage in between.
2. Compare their time boundaries. The continuity test allows a maximum gap of 1 ms between the
   previous clip’s end and the next clip’s start. A real silence breaks the sequence. Respect the
   breath instead of artificially moving the audio forward.
3. Check the source track and the locks on the target lines. With **Merge all tracks**, a locked
   translation can block the entire request.
4. For recitation, check word progression **even for a translation merge**. The model checks Arabic
   continuity across the group. For speech, check the segments and shared boundary without applying
   verse-numbering rules.
5. Check whether the junction is already active or included in a larger group. Extending a group can
   preserve neighboring junctions. To isolate two excerpts, first split the correct boundary, on the
   intended line only.

## Practical cases in recitation

The examples number words in **reading order**, starting from 1. They assume temporally adjacent,
unlocked clips.

| Part A            | Part B                                  | Continuity check result                                             |
| ----------------- | --------------------------------------- | ------------------------------------------------------------------- |
| Words 1 to 4      | Words 5 to 8 of the same verse          | Continuous sequence.                                                |
| Words 1 to 4      | Words 3 to 7                            | Partial overlap is possible; the sequence progresses without a gap. |
| Words 1 to 4      | Words 1 to 4                            | Repeating the same complete range does not progress.                |
| Words 1 to 4      | Words 6 to 8                            | Word 5 is missing.                                                  |
| End of verse 4    | First word of verse 5 in the same surah | Possible when allowing transitions between verses.                  |
| Middle of verse 4 | Start of verse 6, or another surah      | No continuity.                                                      |

**Merge All Subtitles** recalculates groups on the target tracks. Choose whether to stay within the
same verse or allow consecutive verses. First test on a copy if you need to preserve manual groups.
Check long lines, the active word, local effects, and whether the text reappears at the end of the
group.

## Separate case: speech

To actually replace two spoken segments with one, use **Merge into a single subtitle** at the source
junction in a speech project. This changes the structure and carries over the translations. See
[permanent merging and its conditions](../discours/correction.md). To change only the translation
display, keep the visual merge.

[Gestures for merging or splitting](fusion-visuelle.md) and
[coverage check](../traductions/controle.md).

**V4 references** —
[SubtitleVisualMergeService.ts](../../../src/lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService.ts),
[SubtitleVisualMergeTrack.svelte.ts](../../../src/lib/classes/timeline/tracks/SubtitleVisualMergeTrack.svelte.ts),
[MergeControls.svelte](../../../src/lib/components/projectEditor/timeline/MergeControls.svelte).

[Manual contents](../README.md)
