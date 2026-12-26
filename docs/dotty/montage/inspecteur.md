# Transform, crop, remove backgrounds and add a title

Select the clip itself. Distinguish its position from the anchor point, which acts as a pivot. For a
green screen, place the replacement underneath and inspect fine edges at several points. To add a
title independent of the verses, create a text item.

## Reference workflow in the English interface

### Position and crop

Select a video or image. In **Inspector → Transform**, use **Position** to move it and **Anchor** to
choose the point around which it scales or rotates. Keep the zoom axes linked to preserve
proportions. Flip horizontally or vertically only after checking any lettering in the picture.

Adjust **Crop** from the left, right, top and bottom to remove an unwanted edge. Reposition after
cropping. For a still, try **Progressive image zoom** and choose a subtle **Final zoom**.

On desktop, click the image in the preview and drag it to move it. Use the resize handles to scale
it and the rotation handle to turn it. Hold Shift before grabbing a resize handle to crop instead.
When moving the picture itself, hold Shift to constrain movement to one axis. If handles stay
hidden, seek inside the clip and check that its track is unlocked.

### Animate a slow push in

1. Place the playhead just inside the selected shot. Use the diamond beside zoom to set a keyframe
   for the starting value.
2. Move near the end of the shot, add a second keyframe and increase zoom slightly. Scrub back
   through the middle and watch the movement.
3. Use the arrows beside the diamond to jump to the previous or next keyframe. Right-click the
   diamond and choose **Ease in out** under **Easing**. Compare it with **Linear** to see the
   difference near both ends.
4. Click a diamond marker on a clip or the ruler and choose a property to return to its controls. If
   the keyframe button is unavailable, check that the playhead is inside the selected clip and that
   its track is unlocked.

### Remove a background with Chroma key

Put the replacement picture on a lower layer and the presenter above it. Select the presenter and
enable **Chroma key**. Set the key color to the backdrop. Increase **Tolerance** until the
background disappears. Reduce it if clothing starts to vanish.

Increase **Softness** slightly for jagged edges and **Despill** for a colored fringe. **Opacity**
changes transparency across the layer. Check a frame with motion and another with shadows. A
background close to the subject’s clothing color will be difficult to separate.

### Add titles and arrange layers

Under **Text**, drag a title or text item to a text track. With a mouse in the desktop layout,
double-click the item to insert at the playhead. With touch, tap it once. Edit its wording, drag the
ends for duration and use **Edit Text Style** for its appearance.

Open **Layers**. Switch from **Visible now** to **All layers** to find offscreen items. Drag to
reorder, lock finished items and Alt-click the preview to select an item underneath. Hidden content
is excluded from output.

## More details

- [Animate a property and ease keyframes](../montage/images-cles.md)
- [Adjust the frame, layers, overlay and verse elements](../style/composition.md)

**V4 reference** —
[ClipInspector.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/ClipInspector.svelte),
[TextInspector.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/TextInspector.svelte),
[LayersPanel.svelte](../../../src/lib/components/projectEditor/videoPreview/LayersPanel.svelte).

[Manual contents](../README.md)
