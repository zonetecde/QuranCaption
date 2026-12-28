# Adjust the frame, layers, overlay, and verse elements

To move the translation, select its track. To change the frame, darkening, or identifying elements,
open the composition. Check anti-collision if a layer shifts only on long lines. Check the layer
order and duration.

## Reference workflow in the English interface

### Set the canvas size and prevent overlapping subtitles

Open **Style → Video → Composition**. Choose landscape, portrait, square, or custom dimensions.
Select a quality and confirm the dimensions on the apply button. Check every layer after changing
the ratio.

**Subtitles Anti-Collision** moves competing captions apart. Increase **Subtitle Spacing** for more
room. If the preview keeps shifting text you have carefully placed, inspect the neighboring boxes.
Turn off automatic separation only after checking long passages manually.

### Recreate the dark side of the frame

In **Style → Video → Overlay**, enable the overlay, choose black, and start with a moderate opacity.
Choose **Right Fade** to darken the text side of a shot. Adjust coverage to move the transition,
intensity to deepen it, and softness to remove a visible edge. Invert it if the speaker is on the
other side.

A uniform overlay treats the whole picture equally. Center, corner, and vignette modes can leave the
subject visible. Move and resize the fade where those controls are offered. Check that overlay blur
has not softened details you want to keep.

### Add an identifying element

In **Style → Video → Elements**, enable **Surah Name**, **Reciter Name**, or the relevant speaker
label. Choose Arabic, Latin, or both, then adjust spacing, calligraphy, position, size, and opacity.
Check the project’s reciter or speaker field if the label is wrong.

Use **Ayah Container** for a decorative image behind the verse. Choose the image, fit or stretch it,
and adjust its position. Use **Verse Number** for a separate number treatment and check the inline
number to avoid duplication. For a **Video Frame**, adjust horizontal and vertical thickness
separately, then set **Corner Roundness** and **Edge Softness**. For elements with time ranges,
disable **Always Show** to restrict an element to an introduction.

On desktop, click an element in the preview and press **Delete** to turn it off. Its settings are
preserved, and the subtitle under the playhead stays in place. Use **Undo** to restore the element.

### Animate the audio waveform

In **Style → Video → Elements**, enable **Audio Visualizer**. The bars follow audio clips on unmuted
tracks, including cuts, volume changes and fades. Muting the preview alone keeps the animation
visible. The middle of the waveform represents the playhead.

Drag the waveform in the preview and resize it with the handles. In **Circular** mode the ring
scales proportionally. Use **Position X** and **Position Y** for precise placement. Adjust its
width, height, rotation, bar count, spacing and roundness. Enable **Circular** for a ring or turn
off **Symmetric bars** to grow in one direction. Choose matching colors for a solid fill or
different colors for a gradient.

Increase **Sensitivity** for quiet voices, increase **Smoothing** for a gentler response or shorten
**Time span** to scroll faster. Set **Minimum height** to zero to hide bars in silence. These
settings leave the exported sound unchanged.

### Set the stacking order

Open **Layers**, locate the text or overlay, and drag it above or below the other visual items. Lock
titles once placed. Inspect both **Visible now** and **All layers** when a logo disappears at one
point.

## Further reading

- [Choose the target, typography, position, and contrast](../style/texte.md)
- [Recompose to 9:16 for mobile](../demarrage/vertical.md)
- [Distinguish text effects from screen effects](../animations/effets.md)

**V4 reference files** —
[LayersPanel.svelte](../../../src/lib/components/projectEditor/videoPreview/LayersPanel.svelte),
[AntiCollisionNotice.svelte](../../../src/lib/components/projectEditor/videoPreview/AntiCollisionNotice.svelte),
[StyleElements.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/StyleElements.svelte).

[Manual contents](../README.md)
