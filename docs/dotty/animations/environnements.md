# Choose a scene, palette, and background mode

Check whether the user wants to replace the background, overlay a scene, or keep their video with
parallax. Choose the mode explicitly, as it may persist when changing scenes. Check the lighting,
depth, and behavior during pauses. Some controls depend on the scene material.

## Reference workflow in the English interface

### Put a verse inside a scene

1. Pause on a verse with a readable translation. Open **Animations → Video → Environment**. Choose
   **Architecture** and select **White Marble Mosque**.
2. Set **Background Mode** to **Replace Background**. The arches should appear behind the verse.
   Your original clip remains in the timeline.
3. Choose **Royal Blue** under **Palette**. Play the passage through a pause between verses. Watch
   the columns to see when the view moves.

Use the search field or filter by **Architecture**, **Nature**, **Sky & Space**, **Abstract**,
**Water & Atmosphere** or **Books**. Scroll the category strip sideways to see the last groups.
Clear the search, category, and favorites filter if a scene is missing.

### Keep your own video in the scene

Place a landscape on a visible video track and move the playhead inside the clip. Try each
**Background Mode** without moving the playhead.

| Option                  | Details                                                                                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Replace Background      | The scene fills the background. Use this when the recording has no useful picture.                                                                 |
| Overlay                 | Blend the scene over your shot. Lower Opacity to reveal more of the recording. Compare Normal with Screen, which keeps bright details prominent.   |
| Use Video as Background | Place the footage behind the scene. Move Source X and Source Y to position the landscape, then adjust Zoom, Background brightness, and Depth blur. |

For the landscape alone, select **None** in the Environment library, choose **Use Video as
Background**, and adjust **Parallax**. Increase the parallax gradually and watch the frame edges.
**Restore original video** removes the environment and its parallax settings.

### Follow the reading or move during pauses

Under **3D Motion**, apply **Orbit** to Arabic. Return to **Environment** and choose **Arabic**
under **Reading track**. Increase **Camera tracking** to make the view respond more strongly to the
text. A translation can drive the view if that edition is in the project and has its own 3D motion.

| Option | Details                                                                                                     |
| ------ | ----------------------------------------------------------------------------------------------------------- |
| Off    | Only the 3D reading moves the view. Check this first to isolate the effect of Camera tracking.              |
| Auto   | Ambient motion fills gaps without 3D reading. Play across the end of a caption to check the handoff.        |
| Always | Drift continues even while the 3D text moves. Reduce Amplitude for less travel or Speed for a slower drift. |

> If the background stays still, check that the reading track is visible and has a 3D animation at
> this time. Without 3D text, choose **Auto** or **Always** under **Ambient motion**. For parallax
> alone, also check that the amount is above zero.

### Adjust the light, depth, and timing

Choose a palette first. It changes the tint, light, fog, and particles together. Fine-tune **Color**
and **Lighting** with the longest subtitle on screen. Check contrast in the brightest part of the
shot.

| Option                       | Details                                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Depth                        | Adjust the sense of distance. Compare near and far details during movement.                                          |
| Floor height and Reflections | Change the floor level and the strength of reflections in scenes with a reflective surface.                          |
| Moving Fog and Particles     | Use fog to soften distant details. Reduce particles if they distract from small vowel marks.                         |
| Seed                         | Change the placement of generated details. Keep the same seed to reproduce an arrangement.                           |
| Start and End                | Limit the scene to a passage. The values are in milliseconds. Use 12000 and 16000 for a scene from 12 to 16 seconds. |

Controls depend on the scene and background mode. A timed environment appears on the **Animations**
track. **Reset** returns the selected scene to its defaults. Use the bookmark beside the scene name
to save a preset before experimenting.

## Further reading

- [The 63 3D scenes and the no-scene mode](../animations/catalogue-decors.md)
- [Adjust the scene, lighting, and video background](../animations/reglages-decor.md)
- [Keep your video and add depth](../animations/parallaxe.md)
- [Make the 3D camera follow the reading](../animations/suivi-lecture.md)

**V4 reference** —
[EnvironmentPanel.svelte](../../../src/lib/components/projectEditor/tabs/animations/EnvironmentPanel.svelte).

[Manual contents](../README.md)
