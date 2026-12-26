# Layer, limit, and animate multiple screen effects

Assign a range to each effect. Compare each one on its own, then compare them together on a light
cut and a dark cut. If an effect remains subtle around the letters, check its protection, strength,
and margin. Also check the range fades and intensity keyframes.

## Reference workflow in the English interface

### Tune light and subtitle contrast

Choose a passage that crosses a cut between two backgrounds. Include bright details behind part of
the text.

1. In **Animations**, choose **Effects** and then **Screen**. Apply **Light Rays** and move **Source
   X** and **Source Y** toward a bright part of your shot. Set the intensity low enough to preserve
   recognizable details.
2. Enable **Protect subtitles** and open **Advanced**. Adjust **Opacity**, **Strength** and
   **Margin** while checking a frame with small Arabic vowel marks. Leave a little space around the
   subtitle area.

### Give both layers a defined range

1. Open **Timing** and turn off **Entire project**. For this demonstration, set the end to 17
   seconds and the start to 12 seconds. Add a short **Fade in** and a slightly longer **Fade out**.
2. Choose **Floating Dust** from the screen effect library. Lower its **Density** and **Speed**,
   then give it the same range and fades. Use **Active effects** to move between the two layers.

### Animate strength and keep the combination

1. Select **Light Rays** and set an **Intensity keyframe** early in its active range. Move later
   inside the range, add another key and lower the intensity. Scrub across both keys and then
   through the range’s end to check that the beam settles gradually.
2. Choose **Save combination** to store the visible layers. When reusing a combination, review the
   replacement prompt. Lock an existing layer if you need to keep it.

Disable the effects one at a time to find the one covering a letter. Check both the Arabic marks and
the smaller translation.

## Further reading

- [Distinguish text effects from screen effects](../animations/effets.md)
- [Adjust the frame, layers, overlay, and verse elements](../style/composition.md)

**V4 references** —
[ScreenInspector.svelte](../../../src/lib/components/projectEditor/tabs/animations/ScreenInspector.svelte),
[StackActions.svelte](../../../src/lib/components/projectEditor/tabs/animations/StackActions.svelte).

[Manual contents](../README.md)
