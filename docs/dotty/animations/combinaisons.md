# Animation presets

Choose **Cumulative Reading** with **Apply Full Look** to start with grey text. Each word turns
white as it is recited and stays white until the subtitle ends. This preset uses word timings in the
Arabic track and in each [linked translation](../traductions/lier-les-mots.md). Translated subtitles
without word links keep their original colors. The preset adds **Progressive Reading** without
overwriting Text color. **Apply Animation Only** keeps the original text color.

## The Fourteen Text and Screen Combinations

In **Animations → Presets**, check the target, scope, and appearance to apply. The values describe
the intended screen accent for the full look. The animation-only version preserves the existing
appearance. See the [21 3D reading scenes](presets-3d.md) separately.

| Model FR           | Model EN      | Intended screen effect | Intensity | Speed |
| ------------------ | ------------- | ---------------------- | --------- | ----- |
| Pluie de nuit      | Rainfall      | Fine rain              | 76        | 80    |
| Aube dorée         | Gilded Dawn   | Light rays             | 51        | 42    |
| Rémanence          | Afterimage    | Moving mist            | 38        | 55    |
| Aurore boréale     | Polar Lights  | Northern lights        | 73        | 72    |
| Pluie sur la vitre | Rain on Glass | Rain on glass          | 80        | 85    |
| Pellicule solaire  | Film Burn     | Light leaks            | 66        | 75    |
| Lucioles           | Firefly Trail | Fireflies              | 75        | 62    |
| Heure bleue        | Blue Hour     | Twinkling stars        | 80        | 44    |
| Écho VHS           | VHS Echo      | VHS                    | 54        | 74    |
| Première neige     | First Snow    | Snow                   | 63        | 45    |
| Encre de braise    | Ember Ink     | Embers                 | 80        | 70    |
| Pluie d’étoiles    | Meteor Shower | Shooting stars         | 89        | 90    |
| Sauge et papier    | Sage & Paper  | Film grain             | 29        | 48    |
| Eaux calmes        | Still Waters  | Bokeh                  | 28        | 35    |

## Example with Afterimage

1. Choose a passage that is easy to read over a fairly calm image, then preview **Rémanence /
   Afterimage**. The source and translation have opposing entrance movements. The large text echo
   should remain behind the crisp foreground.
2. Compare **Apply Animation Only** and **Apply Full Look** in a compatible scope. The full look
   also includes mist. If the scene is already busy, start with animation only.
3. Check the readability of the echo and shadow on the longest words. Adjust the echo’s size,
   opacity, and offset before reducing the main text. Check the ending cutoff and the translation in
   the next passage.
4. If you like the look, save the result to your own presets. To keep composition elements too,
   review the categories included in a [style preset](../style/presets.md).

[Create your combination](presets-animation.md) and [adjust effects](catalogue-ecran.md).

**V4 references** — [combinations and crossSlide](../../../src/lib/editor/styles/animations.ts),
[AnimationLibrary.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationLibrary.svelte).

[Manual contents](../README.md)
