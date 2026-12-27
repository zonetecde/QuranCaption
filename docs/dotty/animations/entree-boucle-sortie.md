# Combine Entrance, Loop, and Exit

Choose a text target. Test all three phases on the shortest subtitle. Allow for a steady reading
time between the entrance and exit. For a split verse, decide whether the entrance should repeat on
each fragment. If 3D text is active, check that ordinary animations are suspended.

## Add, change or remove an animation

Select the text layer and choose **Global** or **Selected Clips** before picking a card. Use **Add**
to keep compatible effects together. Use **Change** to replace the selected one. Select the applied
effect below the preview to edit its settings, or focus its button and press Enter or Space. Use the
eye to compare and the close button to remove just that item. **Show timing** expands the timing
rows. Scroll the strip if an item is off screen. On touch, hold a card to preview it or see its
options.

For a ready-made combination, use **Presets** beside the library search. To animate held vowels with
a reading bar, see [Madd Stretch](madd-stretch.md).

[Applied animations](../../../src/lib/components/projectEditor/tabs/animations/AnimationStack.svelte)
and
[animation options](../../../src/lib/components/projectEditor/tabs/animations/AnimationInspector.svelte).

## Reference workflow in the English interface

### Make a paired fade

1. Open **Animations**. If the Inspector shows **Composition** and the library asks for a text
   layer, open the target list and choose **Arabic** or a translation. Set the scope, then choose
   **Animations → In → Fade**. For a first test, choose a fixed duration of 250 ms and no delay.
2. Choose **Out → Fade**. Start playback before the clip. Choose **Show timing** below the preview
   and make sure there is enough fully visible time between the two fades.
3. Shorten both fades for brief subtitles. Use **Once per ayah** to play the entrance on the first
   clip of the verse and the exit on the last. Choose **No animation** to clear that phase. On
   selected clips, use **Use global animation** to restore the track’s setting.

### Choose what moves

Under **Animate by**, use **Block** to move text together, **Line** to separate rows, or **Word** to
animate individual words. Use **Stagger** to offset when the lines or words move. Try **Slide Up**
for a title or **Wipe RTL** for Arabic. Check the direction in both Arabic and English.

Under **Sync**, use **Fixed duration** for the length you set, **Clip duration** for one clip,
**Ayah duration** for the verse across clips, or **Word timing** for timed words where the effect
supports it. **Delay** waits after the start. In an exit, **Before end** finishes the animation
early and leaves the text hidden.

Use **Loop** for motion that repeats while text is visible. Set **Cycles** for a fixed number of
repetitions or use **Continuous** and set the duration of one cycle. **Ping pong** plays each cycle
forward and back. Use **Easing** to soften starts or stops. Scrub the active animation strip and
toggle the eye to compare.

### Combine treatments

Add a text effect after choosing the movement. Try an outline or a line reveal, then view each
separately to identify clutter. Keep major motion away from fast word highlights. Use favorites for
frequent choices and save a combination to reuse the timing.

In **Presets** beside the animation search, **Apply Animation Only** keeps the current text
appearance. **Apply Full Look** with **Global** can also include the preset’s Arabic and translation
appearance and screen effect. Check the environment and screen effect in the preset review. Built-in
3D reading presets preserve manual camera movements. Use its preview before you choose **Apply**.

## Further reading

- [Entrance, exit, and loop motions](../animations/catalogue-mouvement.md)
- [Animation timing, motion, and appearance](../animations/reglages-animation.md)
- [The fourteen text and screen combinations](../animations/combinaisons.md)
- [The 21 3D reading presets](../animations/presets-3d.md)
- [Create and reuse an animated combination](../animations/presets-animation.md)
- [Animate a 3D reading](../animations/texte-3d.md)
- [Distinguish text effects from screen effects](../animations/effets.md)

**V4 reference** —
[AnimationLibrary.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationLibrary.svelte),
[AnimationInspector.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationInspector.svelte),
[AnimationTimeline.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationTimeline.svelte).

[Manual contents](../README.md)
