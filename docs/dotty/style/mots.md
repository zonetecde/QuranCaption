# Emphasize certain words

For fixed emphasis, select the words and adjust their appearance. For an effect that follows the
voice, control the word-by-word timing and choose the appropriate animation. Review the passage
after changing the text or its segmentation.

## Reference workflow in the English interface

### Mark one word

Open **Style**. Select **Arabic** or a translation in the Inspector, then choose **Word styles** in
the Library’s **Style** tab. In the word styling tools, choose **Select**. Pick a word in **Video**
or switch to **List** to browse without seeking. In either view, turn on **Multiple selection** to
add words one at a time. On desktop, drag for a range or Ctrl-click to add words. Try a color first,
then compare bold, italic, underline or **Break after word**.

### Reuse a brush

Choose **Brush**. Set the checked properties and apply them to words. **Toggle styles** retains
unrelated properties and lets you remove a matching style with a second click. **Replace styles**
clears other properties. Use **Copy to brush** to reuse a finished treatment, **Save Preset** to
save it for later and **Eraser** to remove individual styling.

Adjust opacity and size before adding a background, glow, outline or shadow. Horizontal and vertical
padding expand a background independently. Shadow offsets move the shadow while blur spreads its
edges. For an underline, choose thickness and position so it does not cross vowel marks.

If you are styling words in a passage with active 3D text, temporarily switch it to the 2D preview
to select words. Restore the 3D view and check that the details remain visible as the text moves.

### Check timing and changes

In **Animations → Word by Word**, compare **Current Word Only** with an effect that offers **Keep on
past words**. Choose **Reveal Word Styles** to reveal manual styles as each word is recited. **Break
after word** stays in effect from the start of the subtitle, even before the word is recited. Replay
at full speed. Editing translation text clears its word styles, so finalize the translation before
styling it.

## Further reading

- [Reuse a style with the word brush](../style/pinceau.md)
- [Recover and correct word-by-word timing](../coran/temps-des-mots.md)

**V4 references** —
[WordStyles.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/WordStyles.svelte),
[WordInspector.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/WordInspector.svelte).

[Manual contents](../README.md)
