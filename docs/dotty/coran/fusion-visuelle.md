# Merge or split the display track by track

Check the shared boundary, locks, passage continuity, and text on both sides. Select the relevant
row. Play before, during, and after the boundary. A continuous translation can coexist with two
consecutive Arabic subtitles. To restore a single break, target that exact row.

## Reference workflow in the English interface

### Find the shared edge

Start with adjacent timed clips and a translation that reads more naturally as one phrase.

1. Open the timeline where two Arabic subtitle clips meet. In our example, verse five of Al-Waqi’ah
   is split into two spoken portions, while the English sentence can stay on screen as one thought.
2. Zoom in and enable **Visual merge** to pin the small links at shared boundaries. Check the time
   of both edges if a link is missing. A gap separates the clips.

### Choose what stays on screen

1. Right-click the link on the English row, then choose **Merge this translation**. Play before and
   after the boundary. The English should stay visible as the Arabic changes.
2. Use **Merge source** on the Arabic row when the Arabic should stay visible across the break.
   **Merge all tracks** uses a shared display group for the boundary. Each subtitle’s own timing is
   retained.
3. Right-click an active link and choose **Split visual merge here** to restore the visible break in
   this row. **Split here on all tracks** restores it across the relevant tracks.

### Apply grouping across a project

1. On a working copy, open the top **Tools** menu and expand **Merge All Subtitles**. Choose **Same
   verse only** to keep display groups within verses, or choose **Across verses** when the reading
   warrants it.
2. Select the target row or **Merge all tracks**, then check the first few joins at normal playback
   speed. An English phrase may need different grouping from another edition.

Play across the join. The translation should stay in place while the Arabic changes. Check which row
you merged before changing any timing.

## Further reading

- [Why is the merge boundary missing or rejected?](../coran/conditions-fusion.md)
- [Choosing between splitting, merging, and linking words](../coran/decouper-ou-fusionner.md)
- [Distributing a translation manually, by recovery, or with AI](../traductions/decoupage.md)

**V4 references** —
[MergeControls.svelte](../../../src/lib/components/projectEditor/timeline/MergeControls.svelte),
[TranslationLane.svelte](../../../src/lib/components/projectEditor/timeline/TranslationLane.svelte).

[Manual contents](../README.md)
