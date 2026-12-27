# Screen Effects and Settings by Effect

In **Animations → Video → Screen effects**, add the effect, check the selected layer, and start with
its intensity. Color and advanced sliders vary by type. The numbers in the table are the catalog’s
initial values. Use them as reference points to restore a setting after making changes.

## Weather / Weather

| Effect FR / EN                | Intensity | Tint    | Effect-specific settings                                                                              |
| ----------------------------- | --------- | ------- | ----------------------------------------------------------------------------------------------------- |
| Light Rain / Light Rain       | 55        | #cee6ff | Density 62, Size 38, Length 54, Direction 39, Depth 65, Blur 18                                       |
| Rain on Glass / Rain on Glass | 85        | #ecf6ff | Density 55, Size 48, Refraction 55, Trail 65, Blur 22, Distortion 46, Reflections 66, Condensation 42 |
| Snowfall / Snowfall           | 76        | #f2faff | Density 59, Size 45, Wind 57, Depth 78, Blur 46, Turbulence 46                                        |

## Atmosphere / Atmosphere

| Effect FR / EN                    | Intensity | Tint    | Effect-specific settings                                                                      |
| --------------------------------- | --------- | ------- | --------------------------------------------------------------------------------------------- |
| Moving Fog / Moving Fog           | 45        | #c0d1db | Density 57, Size 58, Height 68, Depth 65, Turbulence 54, Direction 65                         |
| Floating Dust / Floating Dust     | 67        | #ffdb96 | Density 56, Minimum Size 20, Size 36, Glow 64, Turbulence 55, Direction 48, Depth 74, Wind 37 |
| Twinkling Stars / Twinkling Stars | 83        | #e2edff | Density 55, Size 48, Twinkle 61, Glow 44, Height 65, Points 43                                |
| Heat Distortion / Heat Distortion | 80        | —       | Height 70, Distortion 54, Size 40, Turbulence 45, Wind 56                                     |

## Optics / Optics

| Effect FR / EN            | Intensity | Tint    | Effect-specific settings                                                        |
| ------------------------- | --------- | ------- | ------------------------------------------------------------------------------- |
| Light Rays / Light Rays   | 44        | #ffe3a3 | Source X 22, Source Y 0, Width 57, Length 78, Density 47, Drift 34, Softness 45 |
| Bokeh / Bokeh             | 50        | #ffcd82 | Density 47, Size 62, Blur 43, Outline 53, Depth 73, Wind 63                     |
| Film Grain / Film Grain   | 36        | —       | Size 34, Contrast 48, Dust 26, Scratches 15                                     |
| Light Leaks / Light Leaks | 47        | #ff924f | Source X 9, Source Y 45, Width 49, Drift 53, Softness 58                        |

## Analog / Analog

| Effect FR / EN        | Intensity | Tint    | Effect-specific settings                                                                                                  |
| --------------------- | --------- | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| TV Static / TV Static | 38        | —       | Size 42, Contrast 66, Scan 38, Interference 44                                                                            |
| VHS / VHS             | 83        | —       | Scan 36, Distortion 42, RGB Separation 47, Noise 48, Tracking 46, Wear 52                                                 |
| Glitch / Glitch       | 81        | —       | Frequency 38, Duration 31, RGB Separation 48, Horizontal Offset 48, Block Size 42, Noise 41, Distortion 38, Randomness 62 |
| Old Film / Old Film   | 72        | #ffdaae | Wear 62, Scratches 46, Dust 45, Vignette 58, Jitter 45, Flicker 25                                                        |

## Nature / Nature

| Effect FR / EN                  | Intensity | Tint    | Effect-specific settings                                           |
| ------------------------------- | --------- | ------- | ------------------------------------------------------------------ |
| Fireflies / Fireflies           | 74        | #fff27c | Density 38, Size 53, Glow 62, Turbulence 74, Twinkle 76, Height 54 |
| Falling Leaves / Falling Leaves | 77        | #e59847 | Density 36, Size 55, Wind 64, Rotation 55, Depth 58, Turbulence 55 |
| Embers / Embers                 | 78        | #ff9033 | Density 40, Size 41, Wind 59, Glow 57, Turbulence 55, Length 44    |

## Sky / Sky

| Effect FR / EN                    | Intensity | Tint    | Effect-specific settings                                           |
| --------------------------------- | --------- | ------- | ------------------------------------------------------------------ |
| Shooting Stars / Shooting Stars   | 78        | #d8eaff | Frequency 36, Length 52, Direction 31, Size 53, Glow 52, Height 51 |
| Northern Lights / Northern Lights | 49        | #63f9bf | Height 42, Width 55, Turbulence 53, Density 42, Drift 57           |

## Adjusting the result

- **Intensity and opacity** — compare an image at low and high intensity before reducing layer
  opacity. For an irregular effect, keep the same seed while comparing. Speed and quantity are
  separate.
- **Blending** — Normal for standard compositing, Screen or Add for light, Multiply for darkening.
  On a light background, check that highlights do not make the letters disappear.
- **Protection** — enable protection to reduce the effect around subtitles. Adjust strength, then
  margin. To apply rain across the entire composition, choose **Rain on Glass**, disable protection,
  and check the layer order. Reduce refraction if the marks become illegible.
- **Timing** — check the active range, fades, keyframes, and multiple instances. A keyframe with low
  intensity can explain why an effect is absent at a particular moment.
- **Screen combinations** — compare Gentle Rain, Winter Silence, Golden Hour, Ramadan Nights, Old
  Tarawih, Rainy Window. Before applying, identify unlocked effects that will be replaced. Save the
  current combination if you need to reuse it.

[Example with two layers](calques-effets.md) and [text and screen presets](combinaisons.md).

**V4 reference** — [screenCatalogue](../../../src/lib/core/screenEffects.ts),
[ScreenInspector.svelte](../../../src/lib/components/projectEditor/tabs/animations/ScreenInspector.svelte),
[StackActions.svelte](../../../src/lib/components/projectEditor/tabs/animations/StackActions.svelte).

[Manual contents](../README.md)
