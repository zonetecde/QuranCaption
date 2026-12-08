#pragma once

#include <QObject>

class EditSessionTest : public QObject
{
    Q_OBJECT

private slots:
    /** Covers both answers to the one-time offer for a mismatched first video. */
    void offersFirstVideoFormat_data();
    /** Offers only after placement and keeps the answer when the project is reopened. */
    void offersFirstVideoFormat();
    /** Persists unique, trimmed track names while keeping numbered defaults stable. */
    void namesTimelineTracks();
    /** Reorders relative to tracks of the same kind and removes only a deleted track's clips. */
    void changesTrackOrderAndDeletesOnlyThatTrack();
    /** Adds an empty subtitle track through the project store and records it in history. */
    void addsEmptySubtitleTrack();
    /** Leaves history and the durable manifest intact after rejecting a stale edit. */
    void rejectsStaleSnapshotsBeforePublishing();
    /** Keeps undo per project and discards redo when an edit starts a new branch. */
    void keepsIndependentHistory();
};
