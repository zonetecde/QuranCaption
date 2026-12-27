# Animate a reading in 3D

Choose the reading track and check its word timings. If each line moves as a block, check the rhythm
and synchronization data before changing the path. Test the first and last word, a link, a pause,
and the frame boundaries.

## Reference workflow in the English interface

### Set up the scene

1. Go to **Animations → 3D Motion**, select Arabic and choose **Orbit**. Use **Selected Clips** for
   one verse or **Global** for the whole track. Leave the translation stationary for this exercise.
2. Choose **Automatic** under **Rhythm**. Reliable word timings let the camera follow the
   recitation. A caption with missing or inconsistent timing can fall back to block motion. Select
   **Per caption** deliberately when you want the whole line to stay together. For **Word groups**,
   set **Words per group**.
3. Reduce **Motion intensity** and adjust **Target size** until the word in focus is easy to read.
   Play the entire passage and check the first and last word.

### Check a cut or a seek

Preview from just before the cut and then seek directly into the next line. A visually merged
caption follows its first clip. Setting a shorter export range preserves the surrounding transitions
in the editor. In the rendered file, skipped captions are excluded from the move. A skip inside a
single caption can preserve the transition. Compare the included ranges before changing the path.

[Preview](../../../src/lib/components/projectEditor/videoPreview/NativePreview.svelte),
[caption projection](../../../src/lib/render/nativeCaptions.ts) and
[export ranges](../../../src/lib/services/export/prepareRender.ts).

### Control the camera

Choose **Natural movement**, **Fade** or **Movement + fade**. Use the previous-word hold and fade
controls to leave context visible. On an unlocked source clip, show the timed words in the timeline
and use **Link words** between two words to keep them in the same shot. Use **Highlight the whole
group** to light linked words together.

For Orbit, adjust **Radius** and **Angle** in small steps. Increase **Distance** or widen **Field of
view** to fit longer phrases. A wider angle makes words smaller. **Screen X** and **Screen Y** shift
the whole text on screen, while **Camera X** and **Camera Y** change the apparent spacing of
elements at different depths. Use **Auto framing** and **Safe margin** when words approach the frame
edges.

### Try another path

Try **Panoramic arc**, **Wave** or **Parallax** for a wide scene. **Infinite tunnel**, **Spiral**,
**Staircase**, **Carousel** and **Cinematic path** give stronger travel. Compare **Floating words**,
**Type wall**, **Constellation**, **Gallery**, **Open book** and **Focus** with the same passage.

Use **Temporarily disable 3D** and **Restore 3D** to compare the preview with the same settings.
**No 3D** clears 3D text for the current scope. With selected clips, use **Inherit track** to return
to the track’s setting. Active 3D text pauses ordinary text motion on that target. You can toggle
**Current Word Only** at any time. The 3D path takes priority until you turn 3D off.

On a translation, a word shared by several reading groups appears once in each group. Each group
keeps its words together when they fit on a line. If words repeat or change order, expand the
warning in **Motion** and select a timestamp to review that caption. Use **Per caption** if the
translation is easier to read as a whole.

## Further reading

- [Choose a 3D text path](../animations/trajectoires-3d.md)
- [Adjust 3D text, field by field](../animations/reglages-3d.md)
- [The 21 3D reading presets](../animations/presets-3d.md)
- [Have the 3D camera follow the reading](../animations/suivi-lecture.md)
- [Choose a scene, palette, and background mode](../animations/environnements.md)
- [Move the background, text, or composition](../animations/mouvements-camera.md)

**V4 references** —
[CameraControls.svelte](../../../src/lib/components/projectEditor/tabs/animations/CameraControls.svelte),
[AnimationLibrary.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationLibrary.svelte).

[Manual contents](../README.md)
