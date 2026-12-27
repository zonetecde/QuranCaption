# Move the background, text or composition

Decide what should stay fixed before choosing the target. Zooming the background keeps the text
still. Moving the composition can move the subtitles. Review the end of the range to avoid an abrupt
return, and check the frame corners for empty edges.

## Keyframe Free Camera and move through subtitles

1. In **Animations → Video → Camera Motion**, choose **Text only** for an unlocked text layer or
   **Entire composition** to move everything together. **Background only** keeps subtitles still.
   Select **Free Camera**. Select the applied camera to edit an existing move.
2. Set its active range under **Timing**. Place the playhead inside the range. Set the first
   keyframe on **Position Z** at 0%. Move forward, add another keyframe and increase Z. The camera
   crosses the text plane at 200%. To fly through it, finish beyond 200%. Negative Z pulls away.
   Scrub across the crossing to check the cut.
3. Use **Move in preview** for framing. Adjust X and Y, zoom, pivot, pitch, yaw, roll and **Field of
   view (FOV)** as needed. Check the curves on the axes you changed and return to the first frame to
   verify the start position.
4. To fly through each subtitle as a reading effect, try [Fly Through](trajectoires-3d.md) instead.
   Free Camera uses the keyframes you place. A 3D text path follows the reading rhythm.

[Camera controls](../../../src/lib/components/projectEditor/tabs/animations/CameraPanel.svelte) and
[axes and curves](../../../src/lib/core/cameraMotion.ts).

## Reference workflow in the English interface

### Zoom in while the subtitles stay still

1. Open a project with a visible video and subtitles. Pause a few seconds before the end of a shot.
   In **Animations → Video → Camera Motion**, choose **Background only** and select **Slow Zoom
   In**.
2. In the Inspector, open **Timing** and clear **Entire project**. A short blue block appears on the
   **Animations** track at the playhead. Drag its edges so it ends before the next shot.
3. Start playback just before the block. The landscape should grow while the subtitle size stays
   constant. Keep playing past the block to check the final framing.

For **Slow Zoom In** and **Slow Zoom Out**, **One-way zoom** holds the final framing after the
range. Clear it to release the zoom. Compare both settings on the same frame after the block,
especially when another shot follows.

### Choose what moves

| Option             | Details                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Background only    | Move video layers below the overlay. Use this for a moving landscape with stable captions.                                  |
| Text only          | Move the selected text layer. If the choice is unavailable, select an unlocked text target such as Arabic or a translation. |
| Entire composition | Move the picture, text and screen effects together. Check the margins of long lines during the move.                        |

The selector in the library sets the target for a new movement. You can apply the same move to
different targets and adjust each one separately. To change one already applied, select its row
under **Active animations** and use the selector in the Inspector. To move just one video clip, use
that clip’s transform controls.

### Choose a movement and adjust its character

| Option                                    | Details                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Handheld and Drift                        | Handheld adds small irregular movements. Drift moves more slowly across the frame. Adjust horizontal and vertical amplitude, rotation and the seed under Advanced. |
| Breathing, Slow Zoom In and Slow Zoom Out | Breathing gently varies scale. The slow zooms travel toward or away from a point. Use Pivot X and Pivot Y to choose that point.                                    |
| Punch Zoom                                | Create a brief push toward the subject. Hold controls how long the zoom stays near its peak.                                                                       |
| Pan and Whip Pan                          | Set Direction for a deliberate sweep or a fast accent. Increase Damping to settle a whip pan sooner.                                                               |
| Impact and Bounce                         | Place the playhead where the accent should start. Set its direction and damping, then trim the range.                                                              |
| Shake and Earthquake                      | Compare quick vibration with heavier vertical movement. Start at low intensity and check that text stays readable.                                                 |
| Swing, Pendulum and Wobble                | Compare side-to-side travel, a swing around a pivot and a rocking rotation. Adjust the pivot or rotation where available.                                          |
| Roll and Spin                             | Roll tilts the frame. Spin completes turns. Under Advanced, set Turns and use Reverse to change direction.                                                         |

Use **Intensity** for strength and **Speed** for pace. Click the diamond beside Intensity to set a
keyframe, move the playhead within the range and set a different strength. Review the change from
the start of the range. Use **Fade in** and **Fade out** to soften the boundaries.

### Move, repeat or remove a range

A movement that covers the entire project has no separate timeline block. Select its row and clear
**Entire project** to give it a range. **Impact**, **Bounce**, **Whip Pan** and **Punch Zoom**
already start with a short range at the playhead.

Drag the middle of a block to change when it plays. Drag an edge to change its duration. Use **Add**
in Timing for another range with the same settings. Right-click a block to inspect that movement or
delete just that range. Check which block is selected before pressing Delete.

For independent settings, duplicate the movement in the Inspector. Use the arrows to change the
order, the eye to compare and the lock to protect the settings. Unlock the movement and its text
layer before editing. The bookmark saves the selected movement for another project.

### Avoid empty edges

Pause at the widest part of a movement. For a background or the whole composition, open **Edge
handling**. When movements overlap, the last active movement determines how the edges are filled.

| Option           | Details                                                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Auto Zoom        | Crop into the picture to fill the frame. The combined automatic zoom is limited to 32%. Beyond that, the background is mirrored. |
| Mirror or Repeat | Reflect the image at its edges or tile the image. Look for repeated faces and vertical lines.                                    |
| Blur or Stretch  | Soften the extra area with the Blur control or extend edge pixels. Watch for streaks.                                            |
| None             | Leave the edges untreated. Use this to see how much of the original picture is missing.                                          |

If the crop removes an important detail, reduce the movement or adjust the pivot. Check the first
and last frame in the export format you plan to use.

## Further reading

- [Free Camera and the seventeen preset movements](../animations/catalogue-camera.md)
- [Animate a property and smooth keyframes](../montage/images-cles.md)
- [Make the 3D camera follow playback](../animations/suivi-lecture.md)

**V4 references** —
[CameraPanel.svelte](../../../src/lib/components/projectEditor/tabs/animations/CameraPanel.svelte),
[CameraControls.svelte](../../../src/lib/components/projectEditor/tabs/animations/CameraControls.svelte).

[Manual contents](../README.md)
