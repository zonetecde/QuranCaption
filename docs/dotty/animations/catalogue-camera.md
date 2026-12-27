# Free Camera and the seventeen preset movements

Choose [Free Camera](mouvements-camera.md) to keyframe individual axes. For a ready-made motion, use
one of the seventeen presets below.

In **Animations → Video → Camera Motion**, choose the target for the new movement. For an existing
movement, select its row in the active animations and check the target in the inspector. A camera
applied to a translation does not automatically affect the source.

| Movement FR / EN                  | Range when created             | Use                                                                               |
| --------------------------------- | ------------------------------ | --------------------------------------------------------------------------------- |
| Caméra portée / Handheld          | From the beginning, open-ended | Handheld motion. Reduce rotation to steady the image.                             |
| Tremblement / Shake               | From the beginning, open-ended | Continuous shake. Test over a short range.                                        |
| Séisme / Earthquake               | From the beginning, open-ended | Strong shake. Watch the vertical amplitude and edges.                             |
| Impact / Impact                   | 740 ms at the playhead         | Emphasis at a precise moment. Place the playhead before adding.                   |
| Respiration / Breathing           | From the beginning, open-ended | Add a subtle breathing motion to the shot.                                        |
| Zoom avant lent / Slow Zoom In    | From the beginning, open-ended | Tighten the frame. Decide whether the zoom should remain at the end of the range. |
| Zoom arrière lent / Slow Zoom Out | From the beginning, open-ended | Widen the frame and check where the zoom ends.                                    |
| Zoom impulsif / Punch Zoom        | 1200 ms at the playhead        | Brief zoom on a point. Adjust the hold at the peak.                               |
| Dérive / Drift                    | From the beginning, open-ended | Slow movement. Watch the edges of the scene.                                      |
| Panoramique / Pan                 | From the beginning, open-ended | Directional sweep. Check the direction.                                           |
| Balancement / Swing               | From the beginning, open-ended | Swing around the pivot.                                                           |
| Pendule / Pendulum                | From the beginning, open-ended | Oscillation with the initial pivot at the top.                                    |
| Panoramique éclair / Whip Pan     | 1200 ms at the playhead        | Fast sweep. Check the damping.                                                    |
| Rebond / Bounce                   | 1200 ms at the playhead        | Brief bounce. Check the starting direction.                                       |
| Roulis / Roll                     | From the beginning, open-ended | Gradual tilt. Check the corners.                                                  |
| Oscillation / Wobble              | From the beginning, open-ended | Irregular oscillation. Reduce rotation if it gets in the way.                     |
| Rotation complète / Spin          | From the beginning, open-ended | Rotation. Check the number of turns and frame coverage.                           |

## Example: Zoom that snaps back

Select the correct instance of the zoom. Inspect the end of the range and the zoom hold, then play
the following second. Compare the shot without the second camera or without the clip animation. If
the target point drifts, check the pivot and framing of the underlying shot. If the image moves
outside the frame, reduce the amplitude or adjust the edges.

[Setting up and repeating ranges](mouvements-camera.md), [playback camera](suivi-lecture.md), and
[clip keyframes](../montage/images-cles.md).

**V4 reference points** — [cameraDefaults](../../../src/lib/core/cameraMotion.ts),
[CameraPanel.svelte](../../../src/lib/components/projectEditor/tabs/animations/CameraPanel.svelte).

[Manual contents](../README.md)
