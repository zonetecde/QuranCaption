#pragma once

#include <QObject>

class TimelineDropTest : public QObject
{
    Q_OBJECT

private slots:
    /** Previews a bin drop on the targeted video track without overwriting its audio companion. */
    void previewsTargetedBinDrop();
    /** Places the new lane on the indicated side and leaves linked companion lanes unchanged. */
    void previewsNewTrackDrop();
    /** Supplies both edges of the subtitle track group. */
    void dropsSelectionOntoNewSubtitleTrack_data();
    /** Previews and commits a subtitle selection above or below the existing lanes. */
    void dropsSelectionOntoNewSubtitleTrack();
    /** Moves two selected clips together while preserving the gap in the occupied destination. */
    void movesSelectionWithoutOverwritingItsGap();
    /** Keeps the vertical order and spacing of subtitles in the preview and committed move. */
    void movesSelectionWithItsTrackOffsets();
    /** Overwrites the start of a destination clip instead of redirecting the moved clip. */
    void overwritesDestinationTrack();
    /** Keeps adjacent clips intact and removes orphaned links after a full vertical overwrite. */
    void overwritesOnlyOccupiedRanges();
    /** Shares preview and commit, including stable split IDs and both surviving A/V links. */
    void previewsAndOverwritesLinkedTracks();
    /** Preserves a short, locked caption when editing a different track. */
    void preservesShortSubtitleDuringMediaMove();
    /** Overwrites covered subtitle ranges across tracks and keeps text and rebased word times. */
    void overwritesSubtitlesDuringGroupDrop();
};
