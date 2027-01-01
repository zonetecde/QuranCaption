# Tracks, editing, trimming, loops, and links

Check the track type, lock, insertion point, and available space. For a cutaway, keep the main voice
and monitor the sound of the second shot. A loop extends the content within its clip. Check the join
at each repetition.

## Reference workflow in the English interface

### Read the tracks

Click the time ruler to seek. Hold Ctrl and scroll to zoom, Ctrl+Shift and scroll to move
horizontally, or Alt and scroll to step through frames. Use the waveform to see pauses. For long
recordings you may need to click to generate it. Use **Regenerate Waveforms** in the top toolbar’s
tools menu to refresh waveform data.

Use **Add track** to separate a second picture, voice or text. Rename and reorder from the track
menu. Lock a finished track to protect it. The eye hides a visual track and the speaker mutes audio.
Check both before export.

Use **Collapse row** to make more tracks fit on screen. Use **Expand row** to see its waveform or
individual items again. In the video editor, click or tap a selected clip again to deselect it.

On mobile, swipe vertically to scroll all tracks together in any timeline. Pinch to zoom.
On Android, tap a clip to select it, double-tap it to open **Actions**, or hold and drag it to move
it. Other compact layouts can use a long press for actions.

### Place and trim clips

1. Drag a clip by its middle to move it. Enable snapping to align nearby edges. Press Escape before
   letting go to cancel a drag.
2. Drag an edge inward to shorten a shot. Drag back to restore unused source material. For a
   permanent alternative asset, use **Trim** on the media item instead.
3. Move the playhead inside the clip and select **Split at cursor**. Select the unwanted part and
   delete it. Check for an unintended gap before moving the following clip.
4. To make a cutaway, put a second shot above the main picture. Mute its audio. Play from before the
   cut and confirm the first voice continues.

### Loop a video within its clip

1. Right-click a video on an unlocked video track and choose **Loop to end of clip**.
2. Drag either edge to set the length of the loop. Play past the normal end of the source. The
   picture repeats until the clip’s endpoint.
3. Place another shot after the loop. Play across the cut and check when the linked audio ends.
   Looping the picture keeps the linked audio at its original length.

For a still image, the whole-project background option requires a single clip starting at zero on
its video track.

Choose **Loop to end of clip** again to turn looping off. If the clip is longer than the source
material available from its current start, the video clip becomes shorter.

### Keep sound attached

Use **Link media** on the selected media when picture and sound must travel together. Use **Unlink
media** to slide a picture independently. Link the clips again after checking lip sync. Use **Bind
subtitles** when audio and its captions should move together.

Copy, cut, paste and duplicate work on eligible media selections. Check the destination track and
playhead before pasting. For recitation subtitles, use the word and subtitle controls to preserve
references and translations.

### Navigate a long recording

Add a marker with M at a passage you want to revisit. Zoom out for the whole arrangement, then zoom
into the waveform for the exact cut. **Back 3 seconds** and **Forward 3 seconds** help replay a
short passage. If an edit seems unavailable, check for a locked track, an active background job or
an ongoing export using that media.

## Further reading

- [Move a cut, link items, and manage gaps](../montage/gestes-et-limites.md)
- [View the preview, select the right layer, and compare two renders](../montage/apercu.md)
- [Import, find, and replace media](../montage/medias.md)
- [Transform, crop, mask, and add a title](../montage/inspecteur.md)
- [Add an audio or video transition and adjust the cut](../montage/transitions.md)

**V4 references** —
[Timeline.svelte](../../../src/lib/components/projectEditor/timeline/Timeline.svelte),
[Track.svelte](../../../src/lib/components/projectEditor/timeline/track/Track.svelte),
[TimelineToolbar.svelte](../../../src/lib/components/projectEditor/timeline/TimelineToolbar.svelte).

[Manual contents](../README.md)
