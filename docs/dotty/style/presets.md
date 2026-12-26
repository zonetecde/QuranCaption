# Apply, save, share, or publish a style

Preview the style, then check track matching and the categories to replace. A preset’s example
language indicates its source style. You can apply the same look to another translation. Before
publishing, check images, personal text, fonts, and rights.

## Reference workflow in the English interface

### Compare before applying

Open **Style → Presets → Community**. Search and filter by 16:9, 9:16 or 1:1. Hover to preview on
desktop or hold on touch. Select a preset to configure it. Use **Compare** on a long and a short
passage.

Match each translation in your project to a style. Try **Auto match**, then check the direction and
font. Choose **Keep current style** for a language that already looks right. Review format, source
text, layout, effects, animation, on-screen elements and layer order before **Apply preset**.

For timed items, **Original timing** keeps the original positions. **Relative to project duration**
scales the timing to the new length. Check short intros on long recordings after applying.

A style preset keeps the project’s reading. If a preset font is incompatible with that reading, the
project keeps its current font. Locked layers keep their styles. Check the result for each
translation and verify the Arabic script after applying.

### Save a private look

Choose **Save locally** and name the preset after its format and use. Select the properties and
resources you need. Check the preview and open **My presets** to find it again. From its actions you
can rename it or regenerate the thumbnail.

Use the preset menu’s export or import action for a style JSON file. Test it in a duplicate with
different translations. Confirm whether images and custom text should be carried over. Some CSS
properties are omitted. Use TTF or OTF for preset fonts, or choose the offered replacement when a
web font cannot be included.

### Publish deliberately

Choose **Publish** only for a public preset. Check the cover, personal text, images and fonts in the
review step. Include only resources you can redistribute. To use a shared preset privately, apply it
and save a local copy. Use **Report preset** on inappropriate community content.

## Further reading

- [Create and reuse an animated combination](../animations/presets-animation.md)
- [Adjust the frame, layers, overlay, and verse elements](../style/composition.md)

**V4 references** —
[PresetLibrary.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/presets/components/PresetLibrary.svelte),
[PresetDraft.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/presets/components/PresetDraft.svelte),
[PublishForm.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/presets/components/PublishForm.svelte).

[Manual contents](../README.md)
