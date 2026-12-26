# Make the 3D camera follow the reading

Animate the text on the track that drives the scene. Control tracking during playback, then ambient
motion during pauses. If the background and words move too much in sync, reduce just one movement
first.

## Reference workflow in the English interface

### Give the camera a reading path

Start with a visible Arabic track with word timings. Choose two verses with a short pause between
them.

1. Move the playhead inside the first caption. Open **Animations → 3D → Text**. Set the target to
   **Arabic** and apply **Orbit**. Leave the translation flat so you can compare it with the moving
   Arabic.
2. Start with **Rhythm** on **Automatic**. Check a short word and a long word. If the wrong word
   comes forward, check the timing of the Arabic before changing the camera.

### Make the architecture follow the words

1. Open **Environment → Architecture** and choose **White Marble Mosque**. Select **Replace
   Background** and try the **Royal Blue** palette. Use a foreground column to judge how much the
   scene moves.
2. Set **Reading track** to **Arabic**. If you choose a translation instead, that track must be
   visible and have its own 3D text animation.
3. Set **Ambient motion** to **Off**. Play the phrase again. Only the reading should drive the view.
   Try **Camera tracking** at 45% if the columns move too far.

### Keep movement subtle through a pause

1. Switch to **Auto** so that ambient motion takes over in gaps. Compare **Always** if you want
   drift during the words as well. The two captions in the mosque example touch. To see the switch
   to ambient motion, replay a passage with a gap between captions.
2. Try **Amplitude** at 15%, **Speed** at 22% and **Depth** at 64%. Replay from the same word each
   time. Use the closest column to compare travel, then read the translation through the change of
   verse.

If the view stays still with ambient motion off, check that the reading track is visible and has a
3D text animation at the playhead.

## To explore further

- [Animate a reading in 3D](../animations/texte-3d.md)
- [Choose a scene, palette, and background mode](../animations/environnements.md)
- [Keep your video and add depth](../animations/parallaxe.md)

**V4 references** —
[CameraControls.svelte](../../../src/lib/components/projectEditor/tabs/animations/CameraControls.svelte),
[EnvironmentPanel.svelte](../../../src/lib/components/projectEditor/tabs/animations/EnvironmentPanel.svelte).

[Manual contents](../README.md)
