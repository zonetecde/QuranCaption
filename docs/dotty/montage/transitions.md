# Add an audio or video transition and adjust the cut

Place two compatible clips edge to edge on the same unlocked track. Select the cut and an effect of
the right type. If the duration is reduced, check both sides, neighboring transitions, and
alignment. For a fade in from silence or black with no second clip, use a fade.

## Reference workflow in the English interface

### Apply a transition

Open **Video editor → Transitions**. Place two video clips side by side on one unlocked video track,
with no gap. Drag **Cross Dissolve** onto the cut. For a fade through a single color choose **Dip to
Color**. Use **Audio transitions** for adjacent clips on one audio track.

To add a transition from the library, put the playhead at the cut. With a mouse in the desktop
layout, double-click the transition. On a touch device, tap the card once. The editor uses the
nearest eligible cut. Drag directly onto the cut to choose the track yourself.

Select the transition and adjust **Duration (s)** or **Frames**. **End on edit** finishes at the
cut, **Center on edit** straddles it and **Start on edit** starts there. Linear interpolation
changes evenly. Ease in or out softens one end.

### Why is a transition too short or unavailable?

For **Center on edit**, leave unused source footage after the first shot’s selected end and before
the next shot’s selected start. Trim those edges, then move the second shot against the first. If
only one side has room, choose **Start on edit** when the outgoing source has room after the cut, or
**End on edit** when the incoming source has room before the cut. Shorten the transition if it
reaches another transition.

If you see **This track is locked.**, unlock it before trying again. If you see **This cut has no
available source handles.**, check that both trimmed sources can extend across the cut. If the
editor offers to overlap the clips, read the duration before accepting. The incoming clip and later
clips on that track move earlier, which can affect sync with other tracks.

### Repeat the same treatment

Star a transition for quick access. Use **Set as default** and look for the **Default** badge on the
selected card. Set a default duration and use **Add default transition** at the next suitable cut.
Use **Save preset** to keep a particular configuration.

For a single opening or ending, drag the fade handles at the clip corners. For adjacent audio try
**Cross Fade 0 dB**, then compare the +3 dB and −3 dB alternatives by ear. Listen for a jump or dip
at the join.

## Further reading

- [Transitions, their families, and the required handles](../montage/catalogue-transitions.md)
- [Tracks, editing, trimming, loops, and links](../montage/timeline.md)
- [Mix, fade, clean up, and change speed](../montage/audio.md)

**V4 references** —
[TransitionLibrary.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/TransitionLibrary.svelte),
[TransitionInspector.svelte](../../../src/lib/components/projectEditor/tabs/videoEditor/TransitionInspector.svelte).

[Manual contents](../README.md)
