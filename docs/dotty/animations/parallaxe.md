# Preserve your video and add depth

Place a shot in the timeline and position the playhead within the clip. To keep only the landscape,
choose the neutral scene, then select video mode with parallax. Tell amplitude and speed apart.
Check all four edges, the foreground, and the titles during movement.

## Reference workflow in the English interface

### Start with the unmodified shot

Place a landscape on a visible video track. Choose a shot with a foreground and a distant horizon so
that you can judge the movement.

1. Put a landscape on a visible video track. Choose a moment with a foreground object near a corner
   and a distant landmark, such as a tree and the opposite shore.
2. Open **Animations → Video → Environment**. Choose **None** for the scene, then set **Background
   Mode** to **Use Video as Background**. With **Ambient motion** off and no 3D text, play the
   original shot once.

### Set the strength and speed separately

1. Select **Auto** for **Ambient motion**. This provides movement when the reading track has no 3D
   animation. Choose **Always** if the drift should continue during animated words too.
2. Try **Parallax** at 35%. Set **Amplitude** to 23% to shorten the travel. Lower **Speed** to 25%
   and compare the same phrase. Notice how the near trees move against the far shore.

### Check the corners and the caption area

1. Compare **Mirror** and **Auto Zoom** under **Edge handling**. Watch for reflected trees. Use
   **Zoom** to crop slightly and adjust **Source X** or **Source Y** to keep important details
   inside the frame.
2. Reduce **Background brightness** to 82% in the lake example. Add a little **Depth blur** if the
   leaves still compete with the translation. Inspect the smallest letters at two points in the
   clip.

Check all four corners at the widest point in the move. Reduce parallax or use a tighter crop if the
edges distract from the verse.

## Further reading

- [Choose a scene, palette, and background mode](../animations/environnements.md)
- [Move the background, text, or composition](../animations/mouvements-camera.md)

**V4 reference** —
[EnvironmentPanel.svelte](../../../src/lib/components/projectEditor/tabs/animations/EnvironmentPanel.svelte).

[Manual contents](../README.md)
