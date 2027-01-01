# Set up on Android and use touch controls

Check the system and display mode. On a compact screen, open the inspector for the selected item.
Pressing and holding may show a preview or actions, depending on the card. For files, confirm access
through the system picker and check the output folder before rendering.

## Reference workflow in the English interface

### Find a style or animation on a small screen

In **Style** or **Animations**, tap a subtitle or its translation on the timeline below the preview.
Check the language and **Selected Clips** count below the tracks before applying an effect. The
selection stays active when switching between these two tabs. Use **Clear selection** to apply
changes to the whole language track again. Drag either divider to resize the panels.

Tap the track name on the left to target the whole source, a specific translation or the video.
Hold the name to open the track menu in any editable timeline. Tap another clip to edit it alone.
Scroll down the list to hide the target buttons. Scroll up to bring them back. Search stays visible.
Open a category to see its controls. Use **Presets** beside search for saved combinations.
Hold a card to preview it or see actions for an applied item. Return to the list to change categories. **Find a
feature** in the title bar can take you to the relevant panel.

### Install and prepare

File pickers and available encoders vary by device. Open Google Play from the installation page.
Check device compatibility and the offered version. Leave room for the source, resources and output.
Allow access to the selected media and destination when Android asks. Keep a local copy of
cloud-only recordings.

Start **New project**, choose **Quran recitation** and a 9:16 or 16:9 format. Open **Editor** at the
bottom, use the media control to select the recording and place it on the timeline. Check sound
before adding other layers.

### Edit by touch

To dismiss a bottom sheet, swipe down from its handle or the tabs at the top. For example, in
**Translations**, swipe down from **Editions** or **Tools**. Tap a tab to switch panels.

Tap the logo or project name to save and return to the library. Hold either one or tap the down
arrow beside the name to open the project menu.

On Android, tap a clip and use **Actions** for its menu. Hold and drag to move it. In other touch
layouts, hold a clip for its menu, or tap a media clip and then drag to move it. Pinch to zoom and
drag a clip edge to shorten it. To add a transition by touch, place the playhead at a cut between
compatible adjacent clips and tap a transition once.

On mobile, select one or more clips and tap the red trash icon in the timeline toolbar to delete
the selection. Linked clips are included. Use **Undo** to restore them.

In **Quick actions**, use **Subtitles** to set the start or end at the playhead, split a subtitle or
adjust word timings. **Navigation** groups the previous and next subtitle, marked clips and playback
steps. **Previous Frame** and **Next Frame** move one frame. **Back 2 seconds** and **Forward 2
seconds** make larger jumps.

Use **Multiple selection** to select several clips, then tap a selected clip again to remove it from
the selection. To move words between two adjacent subtitles, turn on **Move words with the
boundary** and drag the shared edge. Both clips need word timings. Quran subtitles must also come
from the same verse.

Choose **Subtitles**, select the verse, touch and drag over its words, set the start and choose
**Add subtitle** at the end. Use **Tools** for timing work. For local alignment, install the engine
module if offered by Google Play. Availability depends on device and installation.

### Style and export

Add a language in **Translations**. Open **Style**, press and hold a preset to preview it, then use
the inspector to configure the selected target. In **Animations**, tap an effect once to apply it.
Tap **Inspector** to adjust it while the library is open. You can also hold an applied card and
choose **Inspector**. On current compact layouts, select an applied card again to inspect it. Use
its remove action to take the effect off. Play through the longest subtitle to check that each line
fits the frame.

For example, choose **Style → Background → Smoked glass**. Hold the applied card, tap **Inspector**
and open **Effects**. Adjust **Background Opacity** until the text stays readable on the brightest
part of the shot.

Tap **Export** in the bottom navigation bar. **Video** opens by default. Drag the handles
between the preview, timeline and settings to resize them. Choose a range, resolution and frame
rate in the lower panel. Scroll down for the file name and other settings.

Tap a format at the bottom to switch exports. Tap **Editor** to return to the previous editor.
You can also swipe left or right across the bottom bar to switch between the editor and export.

On Android check **Save to**,
then start the export and keep the app open while it captures frames. Open the result from the
notification or share it from the monitor. If the device disables the selected codec or rejects the
settings, try a lower resolution or frame rate and choose an available codec.

### Differences from desktop

Use the system picker for media. Mobile uses native media services and touch controls. Reopen a
moved or imported project to check that its media still plays. If you have an iOS build, video
exports go to the app’s exports folder and use MP4. Check the installation page for current
availability.

## Further reading

- [Recompose in 9:16 for phone](../demarrage/vertical.md)
- [Add an audio or video transition and adjust the cut](../montage/transitions.md)
- [Export a full video, a range, or clips](../sortie/video.md)

**V4 reference points** —
[PanelRails.svelte](../../../src/lib/components/projectEditor/PanelRails.svelte),
[ClipCommands.svelte](../../../src/lib/components/projectEditor/timeline/ClipCommands.svelte).

[Manual contents](../README.md)
