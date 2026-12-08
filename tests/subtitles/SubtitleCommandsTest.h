#pragma once

#include <QObject>

class SubtitleCommandsTest : public QObject
{
    Q_OBJECT

private slots:
    /** Rejects invalid edits atomically and clamps a trim to its neighbouring subtitle. */
    void editsSubtitleEdgesWithoutSourceOffsets();
    /** Places recitation cues at the playhead and preserves the exact end of the preceding cue. */
    void authorsRecitationCuesAtPlayhead();
    /** Round-trips an offline verse reference and an unnumbered formula beside free text. */
    void savesOfflineVerseAndFormula();
    /** Keeps Minbar blocks ordered and editable after reopening, and rejects broken references. */
    void roundTripsTranscriptBlocks();
};
