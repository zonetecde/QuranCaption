# Choosing Between Splitting, Merging, and Linking Words

To change when a subtitle switches, adjust the cut. To keep the full translation visible while the
Arabic changes, visually merge that track only. To follow each translated word, link its words to
the Arabic. These three operations serve different needs.

## Reference workflow in the English interface

### Split at the right boundary

Put the playhead strictly inside the passage. Use **Split subtitle** at a word break. Each resulting
clip needs at least 100 ms. If you split by words inside a detected pause of at least 200 ms, play
through the result and check that the pause remains between the clips. When neighboring subtitles
belong to the same verse and have word timings, hold Shift while dragging their boundary to transfer
words.

To separate captions at a shared boundary, open a subtitle’s timeline context menu and choose **Add
gap before** or **Add gap after**. Listen around the new gap to check that the trimmed edge still
includes the whole word.

For many long passages open **Split subtitles → Split by rules**. Choose word count, duration and
stop-sign options. A waqf-only split leaves passages without a matching mark unchanged. Use **Mark
by length** to locate exceptions.

**Split by meaning** sends indexed Arabic words above the limit to a text AI provider. It returns
boundaries. Check the resulting phrases. Passages without word timestamps need timing first.

### Keep English across two Arabic clips

Turn on **Visual merge** in the timeline toolbar. At a shared boundary, right-click the link icon on
the English row and choose **Merge this translation**. Play across the boundary. The English phrase
stays visible as the Arabic changes. Choose **Merge source** for the reverse or **Merge all tracks**
for a common display block.

Use **Split visual merge here** to restore a break on one row, or **Split here on all tracks**. This
changes presentation while retaining the timed pieces. To group captions throughout the project,
open **Tools → Merge All Subtitles**. Choose **Same verse only** or **Across verses**, then choose
the target. Each clip keeps its own timing.

### Link words across languages

In **Translations**, finish trimming the sentence first. Open **Link words**, select an Arabic word
and drag over its corresponding translated phrase. Continue as the selection advances. Linked ranges
can follow a different word order in English.

Use **Clear current** for one bad mapping. **Clear all** removes the set. Word meanings below the
Arabic are reading aids. They do not automatically define links to the sentence translation.

## Further reading

- [Why is the merge junction missing or rejected?](../coran/conditions-fusion.md)
- [Merge or separate the display track by track](../coran/fusion-visuelle.md)
- [Distribute a translation manually, by recovery, or with AI](../traductions/decoupage.md)
- [Link translated words to the Arabic rhythm](../traductions/lier-les-mots.md)

**V4 references** —
[MergeControls.svelte](../../../src/lib/components/projectEditor/timeline/MergeControls.svelte),
[SubtitleClipMenu.svelte](../../../src/lib/components/projectEditor/timeline/track/SubtitleClipMenu.svelte).

[Manual contents](../README.md)
