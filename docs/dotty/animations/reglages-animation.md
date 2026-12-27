# Animation Synchronization, Movement, and Appearance

For vowel detection, manual timing handles, stretch speed and letter reveal, see
[Madd Stretch](madd-stretch.md).

In the inspector for an active animation, check its target and scope before adjusting movement.
Fields vary by family, unit, text type, and variant.

| Setting FR / EN                       | Use                                                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Copy size / Copy size                 | 100% uses the original text size.                                                                                                              |
| Copy opacity / Copy opacity           | Adjusts the visibility of copies behind the subtitle.                                                                                          |
| Horizontal offset / Horizontal offset | Shifts copies horizontally as a percentage of the font size.                                                                                   |
| Vertical offset / Vertical offset     | Shifts copies vertically as a percentage of the font size.                                                                                     |
| Fade in / Fade in                     | How long the effect takes to appear. The capsule stays visible between consecutive words. At 0 ms, the effect appears immediately.             |
| Fade out / Fade out                   | Fade duration before the word ends. The capsule fades before a pause or at the end of the last word. At 0 ms, it disappears immediately.       |
| Glow decay / Glow decay               | How long the glow fades after each word. At 0 ms, it turns off immediately.                                                                    |
| Fade at clip end / Fade at clip end   | The accumulated effect fades at the end of the subtitle. At 0 ms, it stays visible until the cut.                                              |
| Travel time / Travel time             | Time the capsule takes to reach the next word, even on another line. At 0 ms, it moves there immediately.                                      |
| Sync / Sync                           | Fixed duration uses the selected time. Clip duration covers one clip; verse duration covers all its clips. Word markers follow the recitation. |
| Duration / Duration                   | Animation time in milliseconds. 500 ms is half a second. For continuous animation, this is the length of one cycle.                            |
| Delay / Delay                         | How long to wait after the start before launching the animation, in milliseconds.                                                              |
| Before end / Before end               | The exit ends this many milliseconds before the end. The text stays hidden for the remaining time.                                             |
| Once per ayah / Once per ayah         | Plays the entrance on the verse’s first clip or the exit on its last, even if the verse is split across multiple clips.                        |
| Cycles / Cycles                       | Number of repetitions within the available time. Two cycles over four seconds last two seconds each.                                           |
| Continuous / Continuous               | Repeats the animation until the end. Duration sets the length of each cycle.                                                                   |
| Ping pong / Ping pong                 | Each cycle plays the animation forward and then backward. Over two seconds, each direction takes one second.                                   |
| Direction / Direction                 | Chooses the direction of the effect. “Text direction” follows reading order, from right to left for Arabic.                                    |
| Reverse / Reverse                     | Reverses the movement or the animation order of lines or words, depending on the effect.                                                       |
| Intensity / Intensity                 | Adjusts the strength of the effect. 100% is its original intensity.                                                                            |
| Distance / Distance                   | Distance traveled by the text. 100% keeps the model’s distance; 50% halves it.                                                                 |
| Easing / Easing                       | Adjusts speed over the course of the animation. Linear keeps a constant speed. You can also slow down at the start, the end, or both.          |
| Animate by / Animate by               | Animates the text as a single block, line by line, or word by word. The timing setting determines when these elements move.                    |
| Stagger / Stagger                     | Offsets lines or words over time. At 0%, they move together. At 50%, the last is offset from the first by half a cycle.                        |
| Origin / Origin                       | Point around which the text rotates or changes size. Choose the center to keep the middle fixed.                                               |
| Curve, first point                    | The first point sets the start of the curve. X represents time and Y represents progress, from 0 to 1.                                         |
| Curve, second point                   | The second point sets the end of the curve. X represents time and Y represents progress, from 0 to 1.                                          |
| Timing overview / Timing overview     | Click or drag the playhead on a track to scrub through the video. Move the handles to adjust the animation’s start or end.                     |

## Identify the cause of movement that is too fast

1. Compare the passage duration with the time remaining after the entrance and exit phases.
2. For word-by-word or line-by-line animation, reduce the offset between elements and watch the last
   one.
3. Check synchronization with the words or the entire verse. Briefly try a fixed duration to isolate
   a synchronization issue.
4. Re-enable effects one at a time and check 3D variants or local exceptions that may suspend the
   usual movement.

[Entrances and loops](catalogue-mouvement.md), [text effects](catalogue-texte.md), and
[word by word](catalogue-mot-a-mot.md).

**V4 references** — [animationFields](../../../src/lib/editor/styles/animations.ts),
[AnimationControls.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationControls.svelte).

[Manual contents](../README.md)
