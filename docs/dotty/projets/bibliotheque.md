# Sort, search, duplicate, and move projects

Identify whether you need to organize the library, create a variation, or transfer files. Duplicate
before trying anything destructive. A project copy may share its media with the original. Check that
the project reopens and plays sound after moving it.

## Reference workflow in the English interface

### Browse and organize

Use **All projects**, **Recitations** or **Speech** to narrow the grid. Search by project, person or
surah. Select a name under **Reciters** or **Speakers** to see that person’s work. A project without
a person’s name appears under **Unassigned**.

On mobile, tap the magnifying glass on the home screen to search your library. The field opens below
the title bar. Tap **×** in the title bar to clear the filter and close the field.

Star frequently used projects. Switch between grid and list views to compare durations and status.
Use **Sort by** for edit date, creation date or duration, and **Filter by Status** to find work in
progress. Caption coverage measures how much of the content is timed. It cannot confirm that a verse
is correct.

### Edit or copy a project

Use the card’s **Actions** menu to open, duplicate, export or delete it. Use **Duplicate project**
before experimenting with a different look. Ctrl-click multiple cards to select them for actions
such as starring or exporting. Check the count before deleting.

Choose **Show details** on a project card to edit its name or reciter or speaker, and check its
caption and translation progress. Click a status badge to update it. On the **Resume** card, choose
**Change status** from **Actions**. Use **Filter by Status** to find all projects at that stage.

Choose **Actions → Export → Video** to export from the card. The app uses the saved export range, or
the full timeline if no range is set. If the range is invalid or you want to preview a different
cut, open the editor and adjust it under **Export → Video**.

Open the project menu beside the title and use **Rename project**. Drag panel dividers to give the
timeline or preview more room. Right-click a supported side panel to use **Extend panel to bottom**
or **Restore panel height**. Close a side panel, then click its icon at the edge of the editor to
reopen it. The inspector retains its context while closed. **Reset layout** restores the workspace
layout.

### Move to another computer

1. On the project card, choose **Actions → Export → Data with assets** to create a .qc package with
   the local project media. Use **Data only** to save JSON when the other computer already has the
   source files. Choose one of these editable formats to preserve the tracks.
2. On the destination computer, choose **Import** on Home. Select one or more .qc packages or
   project JSON files. You can also select a library backup JSON to restore its projects and
   batches. If a media item is missing, choose **Relocate** from its menu and point to the matching
   recording.
3. Check the timeline, fonts and a rendered sample on the destination before removing any local
   files.

## Further reading

- [Back up, restore, or find a missing file](../projets/sauvegarde.md)
- [Export subtitles, data, images, thumbnails, or projects](../sortie/formats.md)
- [Create, review, and export a batch of projects](../sortie/lots.md)

**V4 reference** — [TitleBar.svelte](../../../src/lib/components/shell/TitleBar.svelte),
[ProjectExplorerSidebar.svelte](../../../src/lib/components/home/ProjectExplorerSidebar.svelte),
[ProjectDetailCard.svelte](../../../src/lib/components/home/ProjectDetailCard.svelte).

[Manual contents](../README.md)
