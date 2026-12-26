# Read the preview, select the right layer, and compare two renders

1. Place the playhead in the middle of the passage, away from fades. Check that a visible image or
   video covers that moment. Listen with tracks isolated to identify the voice.
2. Select the text or media in the timeline, preview, or layer list. If the foreground object makes
   it hard to target the right one, use the layer row or **Alt + click** in the preview to target a
   layer underneath. Check the target name in the inspector.
3. Move or crop the content using its handles, if available. Snapping helps target the center and
   edges. For 3D text, use the **Écran X / Y** settings. Changes to the work view’s display do not
   by themselves define the output dimensions.
4. If several texts shift together, check collision avoidance and the elements covering them. Also
   check the layer order and whether local styles are present.
5. To compare a library card, enable hover preview if desired. Move away from the card, then play
   the edit again. On compact screens, distinguish press-and-hold to preview, selection, and opening
   the inspector. A previewed card may differ from the applied setting.
6. Review the same sentence at normal speed, then in a short rendered file. Check the edges using
   the vertical safe-area guides and the longest translation line.

## If only the preview is having problems

Temporarily disable one resource-intensive layer at a time in a copy. Check the video stack,
environment, and simultaneous effects. If the device reports a track or resolution limit, try fewer
simultaneous shots in a short sequence before reducing the final format.

[Inspecting a shot](inspecteur.md), [composition](../style/composition.md), and
[camera movements](../animations/mouvements-camera.md).

**V4 reference points** —
[VideoPreviewControlsBar.svelte](../../../src/lib/components/projectEditor/videoPreview/VideoPreviewControlsBar.svelte),
[PreviewInteractions.svelte](../../../src/lib/components/projectEditor/videoPreview/PreviewInteractions.svelte),
[LayersPanel.svelte](../../../src/lib/components/projectEditor/videoPreview/LayersPanel.svelte),
[HoverPreviewToggle.svelte](../../../src/lib/components/projectEditor/HoverPreviewToggle.svelte).

[Manual contents](../README.md)
