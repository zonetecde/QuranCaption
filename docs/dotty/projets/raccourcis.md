# Find and customize shortcuts

Start in **Settings → Shortcuts**. Check the current binding, active panel, and selection. A text
field may intercept the keyboard. For a remapped key, rely on the user’s configuration. The tables
below are default references. With the default binding, **Space** also toggles playback on a dialog
background. Focused controls and dialog commands take priority. Minimized or hidden tools release
their shortcuts immediately.

## Find a feature with F1

Choose **Find a feature** in the title bar or press **F1** on desktop (unless reassigned). Search by
the visible label, a synonym or the English name. The search runs offline. Read the path below each
result. Select it or use the arrow keys and Enter. Escape closes the list. The editor opens the
panel and highlights the control. You still choose whether to apply it.

For a missing command, close other dialogs and check the project type, selected clip and active
layer. To find a setting for a particular animation, select its text layer and applied animation. On
mobile, open a project, tap the magnifying glass in the title bar and choose a destination. On the
home screen, the same button searches your library.

**V4 references** —
[FeatureSearch.svelte](../../../src/lib/components/shell/search/FeatureSearch.svelte),
[navigation](../../../src/lib/components/shell/search/navigate.ts).

## Reference workflow in the English interface

### Find or change a binding

On macOS use Command for the Ctrl bindings below. Open **Settings → Shortcuts**. Search by action or
record a shortcut to find its uses. Look at **Available in**. Select a binding or **Add shortcut**,
then press the desired keys or scroll combination. Check conflicts before assigning a combination
that is already used.

Use **Disable action** to remove a binding, **Reset category** for one group or **Reset all** to
return to defaults. Click out of a text field if the expected timeline command is typing instead.
Touch actions work independently.

### Editor

| Shortcut              | Action                                          |
| --------------------- | ----------------------------------------------- |
| Ctrl+Z                | Undo                                            |
| Ctrl+Shift+Z / Ctrl+Y | Redo                                            |
| Ctrl+F                | Open project search to find a verse or passage. |
| Escape                | Dismiss the search panel, even while typing.    |
| Up                    | Move the playhead to the next subtitle.         |
| Down                  | Move the playhead to the previous subtitle.     |

### Video preview

| Shortcut            | Action                                                            |
| ------------------- | ----------------------------------------------------------------- |
| Shift+L             | Layers                                                            |
| Right               | Move the playhead forward 3 seconds.                              |
| Left                | Move the playhead back 3 seconds.                                 |
| Space               | Play/Pause                                                        |
| Page Up / Page Down | Hold to speed up playback. Release to restore the previous speed. |
| F11                 | Toggle Fullscreen                                                 |
| Escape              | Return from fullscreen to the editor.                             |
| I                   | Go to Start                                                       |
| Shift+S             | Preview snapping                                                  |
| Escape              | Deselect layer                                                    |
| Left                | Move left by 1 px                                                 |
| Right               | Move right by 1 px                                                |
| Up                  | Move up by 1 px                                                   |
| Down                | Move down by 1 px                                                 |
| Shift+Left          | Move left by 10 px                                                |
| Shift+Right         | Move right by 10 px                                               |
| Shift+Up            | Move up by 10 px                                                  |
| Shift+Down          | Move down by 10 px                                                |

### Clips and tracks

| Shortcut           | Action                                                            |
| ------------------ | ----------------------------------------------------------------- |
| Ctrl+C             | Copy the selected clips without moving them.                      |
| Ctrl+X             | Copy the selected clips and remove them from the timeline.        |
| Ctrl+V             | Insert copied clips at the playhead.                              |
| Delete / Backspace | Remove the selected clips or transition.                          |
| Enter              | Add the focused media item at the playhead.                       |
| Escape             | Cancel adjustment                                                 |
| Ctrl+T             | Apply the default transition at the cut nearest the playhead.     |
| Escape             | Deselect transition                                               |
| Ctrl+D             | Place a copy of the selected clips or transition at the playhead. |
| Ctrl+K             | Split the selected clips where the playhead crosses them.         |
| Alt+Left           | Jump to the previous clip edge, marker or export boundary.        |
| Alt+Right          | Jump to the next clip edge, marker or export boundary.            |
| S                  | Turn automatic alignment on or off while dragging clips.          |
| U                  | Link selected media so they move together, or unlink them.        |
| M                  | Add or rename a marker at the playhead.                           |
| F2                 | Edit the name shown in the track header.                          |
| Delete / Backspace | Delete an unlocked, removable track and its clips.                |
| Up                 | Move the track up one position in its group.                      |
| Down               | Move the track down one position in its group.                    |
| H                  | Hide the track or show it again.                                  |

### Timeline

| Shortcut         | Action                     |
| ---------------- | -------------------------- |
| Ctrl+Wheel       | Zoom with Scroll           |
| Ctrl+Shift+Wheel | Horizontal Scroll          |
| Wheel            | Vertical Scroll            |
| Alt+Wheel        | Frame-by-frame with Scroll |
| I                | Set export start           |
| O                | Set export end             |
| Y                | Toggle Quick Merge         |

### Subtitles editor

| Shortcut  | Action                                                      |
| --------- | ----------------------------------------------------------- |
| Up        | Select Next Word                                            |
| Down      | Select Previous Word                                        |
| R         | Reset Start Cursor                                          |
| V         | Select All Words                                            |
| C         | Set End to Next Punctuation                                 |
| X         | Set End to Previous Punctuation                             |
| Enter     | Add Subtitle                                                |
| Backspace | Remove Last Subtitle                                        |
| E         | Edit Subtitle at Cursor                                     |
| S         | Start of next subtitle                                      |
| M         | Set Subtitle End Time                                       |
| N         | Set Subtitle Start Time                                     |
| Shift+M   | Set the end and transfer words at the boundary              |
| Shift+N   | Set the start and transfer words at the boundary            |
| T         | Add Custom Text Clip                                        |
| D         | Split Subtitle                                              |
| Ctrl+D    | Split at the playhead and keep the full text on both sides. |
| W         | Refetch WBW Timestamps                                      |
| Delete    | Delete Clip at Cursor                                       |

### Predefined subtitles

| Shortcut | Action         |
| -------- | -------------- |
| B        | Add Basmala    |
| A        | Add Isti'adhah |

### Translations

| Shortcut      | Action                                             |
| ------------- | -------------------------------------------------- |
| Left          | Show the previous subtitle or verse in Focus mode. |
| Right / Enter | Show the next subtitle or verse in Focus mode.     |

### Editing

| Shortcut                                                        | Action                                                           |
| --------------------------------------------------------------- | ---------------------------------------------------------------- |
| Ctrl+A                                                          | Select all subtitles to change their style together.             |
| Ctrl+S                                                          | Insert ﷺ                                                         |
| Ctrl+Enter                                                      | Confirm the current preset name and selection to save or export. |
| Escape                                                          | Exit subtitle editing                                            |
| Enter                                                           | Save the passage you typed or update the segment being edited.   |
| Shift+Enter                                                     | Start a new line in the same transcript segment.                 |
| S                                                               | Delete the speech segment currently being edited.                |
| Ctrl+Space / Shift+Space                                        | Play or pause while typing                                       |
| Ctrl+Left / Shift+Left                                          | Seek back two seconds while typing                               |
| Ctrl+Right / Shift+Right                                        | Seek forward two seconds while typing                            |
| Ctrl+Page Up / Shift+Page Up / Ctrl+Page Down / Shift+Page Down | Temporarily speed up playback while typing                       |
| Left                                                            | Previous word in speech timing                                   |
| Right                                                           | Next word in speech timing                                       |
| Enter                                                           | Set the current word’s end time at the playhead.                 |

### Batch

| Shortcut  | Action                                          |
| --------- | ----------------------------------------------- |
| Alt+Left  | Open the previous project in the review list.   |
| Alt+Right | Advance to the next project in the review list. |

## Further reading

- [Tracks, editing, splitting, loops, and links](../montage/timeline.md)
- [Add manual subtitles and correct a reference](../coran/manuel.md)

**V4 reference** —
[ShortcutsManager.svelte](../../../src/lib/components/settings/ShortcutsManager.svelte).

[Manual contents](../README.md)
