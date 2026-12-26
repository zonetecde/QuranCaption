# Transitions, Their Families, and Required Handles

| Track | Family            | French                | English               |
| ----- | ----------------- | --------------------- | --------------------- |
| Video | Dissolves         | Fondu enchaîné        | Cross Dissolve        |
| Video | Dissolves         | Fondu additif         | Additive Dissolve     |
| Video | Dissolves         | Fondu non additif     | Non-Additive Dissolve |
| Video | Dissolves         | Fondu avec flou       | Blur Dissolve         |
| Video | Dissolves         | Fondu par une couleur | Dip to Color          |
| Video | Motion            | Poussée               | Push                  |
| Video | Motion            | Glissement            | Slide                 |
| Video | Motion            | Zoom avant            | Zoom In               |
| Video | Motion            | Zoom arrière          | Zoom Out              |
| Video | Wipes             | Balayage de bord      | Edge Wipe             |
| Video | Wipes             | Balayage en horloge   | Clock Wipe            |
| Video | Wipes             | Volets                | Barn Door             |
| Video | Iris              | Iris circulaire       | Circle Iris           |
| Video | Iris              | Iris en losange       | Diamond Iris          |
| Video | Iris              | Iris rectangulaire    | Rectangle Iris        |
| Audio | Audio Transitions | Fondu croisé 0 dB     | Cross Fade 0 dB       |
| Audio | Audio Transitions | Fondu croisé +3 dB    | Cross Fade +3 dB      |
| Audio | Audio Transitions | Fondu croisé −3 dB    | Cross Fade −3 dB      |

## Example with Two Clips

A centered 1-second transition generally requires about 0.5 seconds of extra source after the used
end of the first clip and 0.5 seconds before the used start of the second. Clip, frame, and
neighboring-transition boundaries can shorten this duration.

- **End at Cut** — the incoming clip must be able to start earlier.
- **Start at Cut** — the outgoing clip must be able to continue past the cut.
- **Centered at Cut** — check both source handles. If they are insufficient, shorten the used edges
  and move the clips closer together, or choose a compatible alignment.
- **Proposed Overlap** — check the duration before confirming. The operation may move the incoming
  clip and subsequent clips on this track earlier. Listen to the voice again and check that
  subtitles remain in sync.

## Reproducing a Transition

Select the transition to set its duration in seconds or frames, then its interpolation. Depending on
the effect, check the direction, softness, strength, or color. Compare it on a moving cut and a
static cut. Save a preset to reuse the treatment. Setting a default transition changes the choice
for future insertions. Check the default duration separately.

[Mouse or touch insertion gestures](transitions.md) and [track mixing](audio.md).

**V4 references** — [transitionCatalog](../../../src/lib/core/transitions.ts),
[TransitionLibrary.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/TransitionLibrary.svelte),
[TransitionInspector.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/TransitionInspector.svelte),
[transitionPlan.ts](../../../src/lib/editor/timeline/transitionPlan.ts).

[Manual contents](../README.md)
