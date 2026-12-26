# Move a clip, link items, and manage gaps

## Choose the right operation

| Intent                                                            | Gesture or command                                                                           | Check                                                                                                  |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Change the visible duration                                       | Drag a clip edge                                                                             | Avoid accidentally moving adjacent content.                                                            |
| Move the video and its audio together                             | Select the relevant media, then **Link Media** if available                                  | Check for locked tracks and room for the linked items. Unlink media before moving items independently. |
| Keep two copies of the text                                       | **Split while keeping text** inside the passage                                              | Check that the repetition is intentional.                                                              |
| Distribute the words                                              | **Split at cursor by words**                                                                 | Check the markers and the space on both sides of the new boundary.                                     |
| Move a word from one subtitle to another                          | Enable **Move words with boundary**, then drag their boundary                                | Both subtitles must have timestamped words. In recitation, they must belong to the same verse.         |
| Change how a translation is displayed without affecting the audio | [Visual merge](../coran/fusion-visuelle.md) on its lane                                      | Replay both parts on either side of the boundary.                                                      |
| Insert blank time or remove a gap                                 | **Create space before**, **Create space after**, or **Close gap** when the action is offered | Check all affected tracks and synchronization afterward.                                               |

## Selection and tracks

Use the ruler to position the playhead. Markers and in and out points help you find an area. Clear
them once you have finished checking. Expand the relevant lane, zoom in on the timeline, and enable
snapping to bring boundaries closer together. To copy a clip, check the duplication point and
available duration.

Depending on the track type, the track menu lets you add, name, lock, hide, mute, collapse, or
reorder it. Collapsing does not delete content. If a lock is inherited, manage it on the track that
holds it. Before removing an entire track, check the clips it contains.

**On a touchscreen**, enable multiple selection, then tap the items you want. Tap a selected clip
again to remove it from the selection. Check the number of clips before performing a group action.

[Navigation and loops](timeline.md) and [shortcuts](../projets/raccourcis.md).

**V4 reference points** —
[TimelineToolbar.svelte](../../../src/lib/components/projectEditor/timeline/TimelineToolbar.svelte),
[ClipCommands.svelte](../../../src/lib/components/projectEditor/timeline/ClipCommands.svelte),
[TrackHeader.svelte](../../../src/lib/components/projectEditor/timeline/TrackHeader.svelte),
[TranslationLane.svelte](../../../src/lib/components/projectEditor/timeline/TranslationLane.svelte).

[Manual contents](../README.md)
