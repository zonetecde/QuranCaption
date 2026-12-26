# Adjust the environment, lighting, and video background

## Choose how it relates to the footage

| Mode in panel                                          | Result and verification                                                                                                                         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Remplacer le fond / Replace Background                 | The environment replaces the background. Check that a scene has been selected. The clip remains in the edit.                                    |
| Superposer / Overlay                                   | Overlay the environment on the footage. Check opacity and blending with an actual selected scene. Compare over a light area, then a dark one.   |
| Utiliser la vidéo comme fond / Use Video as Background | Use the media at the playhead. Adjust parallax, source position X/Y, zoom, brightness, and depth blur. Can be used even with the neutral scene. |

The mode may remain selected when switching cards. Review this choice before changing media.
Available settings vary by scene, mode, and whether motion is enabled.

## Control the view

1. Choose the driver track. To follow English, an added translation must be visible and animated in
   3D at that moment. To follow the Arabic rhythm, select the source track. If the track has been
   removed, choose another existing track.
2. Adjust camera tracking, then depth. In video-only mode, zero parallax disables the effect. If a
   scene obscures the landscape, check the mode before adjusting intensity.
3. Choose the ambient motion. **Désactivé** leaves control to playback. **Auto** animates passages
   without 3D playback. **Toujours** overlays motion during playback. Compare speed and amplitude
   separately while paused.
4. Check the edges at extreme movements. Mirroring may duplicate a face or tree. Try cropping with
   zoom, then recenter the source. Edge blur settings depend on the selected processing.
5. Check the range’s start and end in the animation track. Compare just before and after. Restore
   the original video if the effect should disappear.

## Lighting and materials

Choose the palette before fine-tuning color, lighting, fog, and particles. The original palette
restores the scene’s own values. An individual adjustment may switch the palette to a custom one.

| Palette FR / EN                 | Tint    | Lighting | Fog | Particles |
| ------------------------------- | ------- | -------- | --- | --------- |
| Bleu royal / Royal Blue         | #4585ff | 105      | 32  | 18        |
| Vert émeraude / Emerald Green   | #20db98 | 97       | 38  | 14        |
| Or rose / Rose Gold             | #ff9e8d | 108      | 56  | 17        |
| Blanc pur / Pure White          | #ffffff | 116      | 48  | 8         |
| Bleu nuit / Midnight Blue       | #5854d6 | 74       | 21  | 24        |
| Noir et argent / Black & Silver | #c4ccda | 68       | 12  | 6         |

- **Floor and reflection** depend on the capabilities of the [environment](catalogue-decors.md). Try
  a scene with a reflective surface if these controls are unavailable.
- **Fog** varies with the material and video mode. **Seed** varies a distribution. Keep the same
  seed to compare two intensity levels.
- Before a major change, save the available setting using the bookmark. Resetting the scene and
  restoring the original footage have different effects.

**V4 references** —
[EnvironmentPanel.svelte](../../../src/lib/components/projectEditor/tabs/animations/EnvironmentPanel.svelte),
[environmentDefaults](../../../src/lib/core/cameraMotion.ts).

[Manual contents](../README.md)
