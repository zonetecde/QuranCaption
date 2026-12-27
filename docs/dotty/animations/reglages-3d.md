# Adjust 3D Text, Field by Field

The limits correspond to the V4 settings. The numeric columns show the range and the initial value
outside a preset. Lists and switches are set by their labels. Presets, reading direction, and
inherited values can change the visible initial state.

- **Rhythm / Rythme** — Automatic, Per subtitle, Word by word, Word groups. The word count appears
  in group mode. Group highlighting is for linked words.
- **Direction / Sens** — automatic or explicit, left to right or right to left. Start with automatic
  to compare Arabic and translation.
- **Transition / Transition** — Natural movement, Fade, Movement + fade. Fade settings appear when
  the mode includes a fade.
- **Duration / Durée** — choose relative duration or fixed travel time. The margin depends on auto
  framing. Opacity, size, distance fade, and neighbor blur settings require visible neighbors.

## Playback, Grouping, and Transition

| FR / EN                                                | Range     | Initial          | Effect                                                                                                                                                      |
| ------------------------------------------------------ | --------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rythme / Rhythm                                        | List      | Automatic        | Chooses what the camera follows. In automatic mode, it follows words if their timings are reliable; otherwise, it follows the entire subtitle.              |
| Mots par groupe / Words per group                      | 2 to 12   | 2                | Number of words framed together. Words manually linked always stay together.                                                                                |
| Amplitude du mouvement / Motion intensity              | 0 to 150  | 80               | Amplifies scene movement. Reduce this value for a more subtle path.                                                                                         |
| Taille de la cible / Target size                       | 30 to 240 | 100              | Desired text size at the center. Auto framing may reduce it to prevent letters from being cut off.                                                          |
| Direction / Direction                                  | List      | Automatic        | In automatic mode, words move from left to right for Arabic and other right-to-left text, and the other way for everything else. Word order stays the same. |
| Transition / Transition                                | List      | Natural movement | Movement brings words into and out of frame. Fade makes them appear and disappear gradually. You can combine both.                                          |
| Surligner le groupe entier / Highlight the whole group | Switch    | Disabled         | With word-by-word highlighting, the entire group lights up at once. Disable this option to follow only the recited word.                                    |

## Framing

| FR / EN                            | Range      | Initial | Effect                                                                              |
| ---------------------------------- | ---------- | ------- | ----------------------------------------------------------------------------------- |
| Champ de vision / Field of view    | 35 to 105  | 64      | A wider angle shows more of the scene and makes words appear smaller.               |
| Distance / Distance                | -30 to 180 | 0       | Increase this value to move the text farther from the camera.                       |
| Caméra X / Camera X                | -50 to 50  | 0       | Moves the camera horizontally. Nearby words shift more than distant words.          |
| Caméra Y / Camera Y                | -40 to 40  | 0       | Moves the camera up or down. The shift is more pronounced in the foreground.        |
| Inclinaison / Tilt                 | -45 to 45  | 0       | Tilts the text forward or backward. The top or bottom moves closer to you.          |
| Rotation horizontale / Yaw         | -50 to 50  | 0       | Turns the text left or right, like a swinging door. One side moves closer to you.   |
| Roulis / Roll                      | -45 to 45  | 0       | Rotates the text flat, like the hands of a clock. At 0°, the line stays horizontal. |
| Écran X / Screen X                 | -50 to 50  | 0       | Shifts all text left or right in the image, regardless of its depth.                |
| Écran Y / Screen Y                 | -50 to 50  | 0       | Shifts all text up or down in the image, regardless of its depth.                   |
| Cadrage automatique / Auto framing | Switch     | Enabled | Adjusts the text size and position to keep it in frame during playback.             |
| Marge de sécurité / Safe margin    | 0 to 30    | 7       | Free space that auto framing leaves around the text.                                |

## Depth

Select the applied **3D Motion** effect and expand **Depth**. For the twelve
[depth paths](trajectoires-3d.md), the trajectory already includes travel along the viewing axis.

| Control         | Range    | Default | What changes                                                     |
| --------------- | -------- | ------- | ---------------------------------------------------------------- |
| Depth motion    | 0–200    | 0       | Adds travel to the original fifteen paths only.                  |
| Entry depth     | 0–250    | 100     | Distance to the reading plane before the word is read.           |
| Exit depth      | 0–250    | 100     | Travel away from the plane after reading.                        |
| Depth spacing   | 0–250    | 100     | Distance between successive words along the viewing axis.        |
| Camera crossing | Off / On | On      | Fade at the lens. Turn off to stop in front of it.               |
| Reverse depth   | Off / On | Off     | Swap incoming and outgoing paths while preserving reading order. |
| Depth fading    | 0–100    | 65      | Dim distant words.                                               |
| Depth of field  | 0–6      | 1.5     | Blur away from the reading plane.                                |

For a specific moment in a shot, [keyframe Free Camera](mouvements-camera.md) separately.

## Travel Time and Hold

| FR / EN                                                   | Range     | Initial  | Effect                                                                                                        |
| --------------------------------------------------------- | --------- | -------- | ------------------------------------------------------------------------------------------------------------- |
| Durée relative / Relative duration                        | Switch    | Disabled | Adapts travel duration to the length of each word or group. Disable to choose a duration in milliseconds.     |
| Transition (%) / Transition (%)                           | 1 to 50   | 25       | Portion of the word or group duration used to calculate the transition. A higher value makes movement slower. |
| Transition (ms) / Transition (ms)                         | 0 to 3000 | 640      | Increase this duration to slow entries and exits. The path shortens if the recitation is fast.                |
| Anticipation / Anticipation                               | 0 to 100  | 50       | Increase this value to bring the next word in earlier, before its recitation begins.                          |
| Persistance du mot précédent (%) / Previous word hold (%) | 0 to 100  | 50       | Increase this value to keep the previous word visible longer after the next one begins.                       |
| Durée du fondu (%) / Fade duration (%)                    | 10 to 100 | 100      | Portion of the transition used for the fade. At 100%, the fade lasts for the entire path.                     |
| Intensité du fondu (%) / Fade intensity (%)               | 25 to 200 | 100      | Increase this value to make words more transparent midway through the fade.                                   |
| Adoucissement / Smoothing                                 | 0 to 100  | 90       | At 0%, progression is even. Increase this to soften the camera’s start and stop.                              |
| Maintien minimum / Minimum hold                           | 0 to 95   | 10       | Minimum portion of time reserved for reading between movements. A longer hold leaves less time for the path.  |
| Flottement au repos / Drift                               | 0 to 20   | 3        | Adds a slight back-and-forth camera movement, even while it stays on a word.                                  |

## Path Settings

| FR / EN                                   | Range     | Initial  | Effect                                                                                        |
| ----------------------------------------- | --------- | -------- | --------------------------------------------------------------------------------------------- |
| Rayon / Radius                            | 70 to 200 | 100      | Sets the radius of the circle around the camera on which words are arranged.                  |
| Positions / Positions                     | 4 to 30   | 14       | Number of positions in a full rotation. More positions bring words closer together.           |
| Angle / Angle                             | 15 to 65  | 26       | Sets the angle between words or their orientation, depending on the scene.                    |
| Hauteur / Height                          | -35 to 35 | 8        | Sets the vertical spacing between words. A negative value reverses the depth.                 |
| Profondeur / Depth                        | 5 to 85   | 38       | Increases the depth difference between nearby words and those that appear far behind.         |
| Point de fuite / Vanishing point          | -50 to 50 | 12       | Shifts left or right the point where distant words appear to emerge.                          |
| Décalage latéral / Side shift             | -55 to 55 | 24       | Sets the range of sideways movement in the tunnel.                                            |
| Axe horizontal / Horizontal axis          | Switch    | Disabled | Rotates the spiral around a horizontal rather than vertical axis.                             |
| Espacement / Spacing                      | 15 to 100 | 42       | Spreads words farther apart or brings them closer along the path.                             |
| Dispersion / Spread                       | 0 to 70   | 25       | Increases random position variation for a less regular layout.                                |
| Amplitude du flottement / Float amplitude | 0 to 20   | 4        | Sets how far words float up and down.                                                         |
| Graine aléatoire / Random seed            | 0 to 9999 | 17       | Changes the random arrangement of words. Use the same number to restore the same arrangement. |
| Colonnes / Columns                        | 2 to 10   | 3        | Number of words or groups on each line before moving to the next.                             |
| Courbure / Curvature                      | -50 to 85 | 35       | Increases the curve of the path. A negative value curves it in the opposite direction.        |
| Distance maximale / Maximum distance      | 10 to 120 | 60       | Limits how far words can move in the scene to avoid large gaps.                               |
| Points de passage / Waypoints             | 3 to 14   | 6        | Number of steps before the path curve repeats.                                                |

## Neighbors and Lighting

| FR / EN                                | Range     | Initial | Effect                                                                                                             |
| -------------------------------------- | --------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| Luminosité / Brightness                | 40 to 180 | 100     | Brightens or darkens foreground text.                                                                              |
| Chaleur / Warmth                       | -50 to 50 | 0       | Positive values shift the text toward red; negative values shift it toward blue.                                   |
| Mots précédents / Previous words       | 0 to 4    | 2       | Number of previous words or groups to keep visible in addition to the one crossing the frame.                      |
| Mots suivants / Upcoming words         | 0 to 4    | 2       | Number of words or groups to show ahead of time, before the transition begins.                                     |
| Opacité des voisins / Neighbor opacity | 0 to 100  | 35      | Reduce this value to fade neighboring words. At 0%, they are hidden outside the transition.                        |
| Taille des voisins / Neighbor size     | 15 to 110 | 65      | Size of neighboring words relative to the followed word. At 50%, they are half-size before perspective is applied. |
| Atténuation à distance / Distance fade | 0 to 200  | 100     | The higher this value, the more transparent distant words become.                                                  |
| Flou de profondeur / Depth blur        | 0 to 6    | 1.3     | Blurs neighboring words to draw attention to the recited word.                                                     |

[Choose a path](trajectoires-3d.md) and [test it on a recitation](texte-3d.md).

**V4 references** — [cameraControls](../../../src/lib/classes/styles/definitions/animations.ts),
[CameraControls.svelte](../../../src/lib/components/projectEditor/tabs/animations/CameraControls.svelte).

[Manual contents](../README.md)
