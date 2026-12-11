#pragma once

#include <QObject>

class TimelineClipTest : public QObject
{
    Q_OBJECT

private slots:
    /** Duplicates a linked pair at the playhead without overwriting existing clips. */
    void duplicatesLinkedMedia();
    /** Keeps copied clips, offsets and links after a cut and across repeated pastes. */
    void pastesMixedSelectionAfterCut();
    /** Cuts a selected linked pair and a subtitle in one undoable operation. */
    void splitsLinkedMediaAndSubtitle();
    /** Follows audio through moves, trims and splits, and removes bindings in one undoable edit. */
    void editsAudioWithBoundSubtitles();
    /** Recovers the unused video after an overwrite with a longer, fully used linked audio clip. */
    void extendsASeparatelyCutRightEdge();
    /** Keeps two overlapping pairs selectable and makes linked and independent edits durable. */
    void editsOverlappingMedia();
    /** Reports the reachable edges and applies the same limits to clips with staggered starts. */
    void reportsLinkedTrimBounds();
    /** Keeps linked occurrences on a locked track intact through direct and indirect edits. */
    void protectsLockedTracks();
    /** Removes the selected entity or its linked pair and restores it with one undo. */
    void deletesSelectedClips();
    /** Applies a shared trim delta and deletes an unlinked selection as one operation. */
    void trimsAndDeletesMultipleClips();
    /** Links different occurrences explicitly and deletes the whole linked group in one edit. */
    void togglesManualClipGroups();
};
