# Create and Reuse an Animated Combination

To reuse a pair of fades, choose a target whose selected clips have identical animations. Save the
combination, then test it on another passage. Check whether the app also understands the appearance
or only the motion.

## Reference workflow in the English interface

### Build an entrance and exit

Have one short verse and one longer verse ready. Save a copy of the look you want to preserve before
applying another preset.

1. Open **Animations** and select the Arabic target. In **In**, choose **Fade** and use a **Fixed
   duration** of 360 milliseconds. Enable **Once per ayah** so an entrance occurs at the first part
   of a split verse.
2. Switch to **Out**, choose **Fade** again and set its duration to 230 milliseconds. Enable **Once
   per ayah** for the exit as well so it plays on the last part. Check a short subtitle in **Active
   animations** to make sure it spends enough time fully visible.

### Save the pair as a personal preset

1. Select **Save Preset** in the animation inspector, enter Soft Verse and confirm. If you have
   selected multiple clips, their animations need to match before you can save them as a
   combination.
2. Wait for the generated thumbnail to appear in the preset library. The saved preset stays
   available under your custom combinations.

### Apply and review your preset

1. Select a later Arabic subtitle and switch to **Selected Clips** to test a local change. Open Soft
   Verse and review what the preset will replace. Use **Preview** to check the timing before
   **Apply**.
2. Use **Apply Animation Only** to preserve the target’s appearance. For a broader look you want to
   share, save a style preset with animations included and use its style JSON export. Review the
   categories and resources it includes before handing it to another editor.

If the text vanishes too early, check the exit timing against the shortest clip. Verify the target
and the scope before applying to more clips.

## Further reading

- [The fourteen text and screen combinations](../animations/combinaisons.md)
- [The fifteen 3D playback presets](../animations/presets-3d.md)
- [Combine entrance, loop, and exit](../animations/entree-boucle-sortie.md)
- [Apply, save, share, or publish a style](../style/presets.md)

**V4 references** —
[AnimationLibrary.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationLibrary.svelte),
[AnimationInspector.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationInspector.svelte).

[Manual contents](../README.md)
