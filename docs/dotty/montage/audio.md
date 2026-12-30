# Mix, reduce, clean up, and change speed

Listen to tracks separately before applying processing. A doubled voice may come from the video’s
audio playing alongside an independent recording. Check peaks, consonants, and silences after making
corrections. Check synchronization after changing the speed.

## Reference workflow in the English interface

### Balance the mix

Play a section with every track active. Mute tracks one at a time to find duplicate voices.
Overlapping audio plays together. Select the audio clip and open **Inspector → Mix**. Adjust
**Volume** for that clip or use the track level for a whole recording. Use **Balance** to shift the
sound left or right. Muting the preview alone does not silence the exported track.

### Lower a second sound under speech

Alt-click the volume line (Option-click on Mac) to add a point just before speech. Add another at
the start and drag it down. Add two more around the end of the sentence to return to the original
level. Hold Shift while dragging a point to constrain movement to one axis. Double-click a point to
remove it or double-click the line to reset the clip volume. Listen before and after the edit.

Drag the fade handles at the clip corners to set the fade lengths. Once a fade has a length, move
its curve handle to change its shape. Double-click the fade handle to remove that fade or
double-click its curve handle to reset the curve.

### Change the speed of a clip

Right-click an audio or video timeline clip and choose **Change media speed**. Select a slower or
faster speed, then apply it. The editor adds a new file to Project media and updates the selected
clip’s source and duration. Replay the edited part from just before it starts.

The **Adapt subtitles to the new audio duration** option appears for a timeline audio clip that
covers at least 90% of the project when subtitles exist. If you have captions for that recording,
use the option and check the timing near the beginning and end. For a short clip, check and correct
its subtitles separately.

### Process a noisy recording

If you plan to use AI Segmentation, align the original audio first. Echo and reverb can make
alignment less reliable. Then open **Audio effects** and choose the timeline audio clip. Try
**Denoise** on steady background noise. Start with low reduction to keep the voice natural. Use
**Voice clarity** for low rumble and adjust presence if consonants sound dull.

**Light echo** controls repeat delay and intensity. **Light reverb** controls room size and
reflection strength. Choose **Preview 10 seconds** and compare a quiet breath and a loud word.
**Apply effect** adds a processed WAV to the project and switches the selected clip to it.

Right-click an audio track or clip, or select a clip and open **Audio effects** in the inspector.
Choose **Normalize audio**, then **This track** or **All audio tracks**. The second option uses one
loudness target across unmuted tracks. In **Tools**, choose a track by name or all tracks. Listen to
overlapping passages afterwards. Two clips playing at once can still make the mix louder.

## Further reading

- [Clean up the voice and check the audio source](../montage/traitement-audio.md)
- [Slow down a recitation with its subtitles](../montage/vitesse.md)
- [Tracks, editing, trimming, loops, and links](../montage/timeline.md)

**V4 references** —
[AudioEffectsModal.svelte](../../../src/lib/components/modals/tools/AudioEffectsModal.svelte),
[MediaSpeedModal.svelte](../../../src/lib/components/modals/tools/MediaSpeedModal.svelte),
[ClipEnvelope.svelte](../../../src/lib/components/projectEditor/timeline/track/ClipEnvelope.svelte).

[Manual contents](../README.md)
