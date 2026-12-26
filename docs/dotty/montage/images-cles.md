# Animate a property and smooth keyframes

For a shot that starts still and then zooms in, keep the same value at the start and end of the
pause. Then set the final value. Adjust the curve only after checking these three points. Replay the
next cut to spot any jump.

## Reference workflow in the English interface

### Key the opening and the hold

Use an unlocked background clip long enough to hold the opening shot and finish the move before the
cut.

1. Open **Video editor**, select an unlocked landscape clip and locate **Transform** in the
   Inspector. Keep the **Zoom** axes linked so the image retains its proportions.
2. Move the playhead inside the clip and click the diamonds beside **Zoom** and **Position** to
   record their starting values. Move a little later and add a second pair of keys with identical
   values. The opening frame now holds up to that second point.

### Add and ease the push

1. Move about two seconds later, while the playhead is still inside the clip. Add a third **Zoom**
   key and set the scale to 117 percent. Add a **Position** key at the same time and move the
   horizontal value to minus five percent.
2. Use the previous keyframe arrow to jump to the beginning of the push. Right-click the **Zoom**
   diamond and choose **Ease in out**. Set the same easing on the **Position** diamond at that time
   to keep the two movements together.

### Inspect the shot through the next edit

1. Scrub the start, middle and end of the move. Check the edges of the image and verify that the
   subtitles stay anchored. The final framing should hold once you have passed the last key.
2. To remove an individual key, go to its exact time and toggle its diamond. Use the Transform reset
   only when you want to clear that entire section’s settings and curves.

If the subtitles grow too, check what you selected. Animate the background clip and leave the
composition scale unchanged.

## Learn more

- [Transform, crop, remove the background and add a title](../montage/inspecteur.md)
- [Move the background, text or composition](../animations/mouvements-camera.md)

**V4 references** —
[KeyframeControls.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/KeyframeControls.svelte),
[TimelineKeyframeMarkers.svelte](../../../src/lib/components/projectEditor/timeline/TimelineKeyframeMarkers.svelte).

[Manual contents](../README.md)
