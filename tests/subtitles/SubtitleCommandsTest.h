#pragma once

#include <QObject>

class SubtitleCommandsTest : public QObject
{
    Q_OBJECT

private slots:
    /** Reviews, applies and undoes an entire alignment, rejecting stale and conflicting batches. */
    void appliesReviewedAlignment();
    /** Persists AI cues bound to their overlapping timeline audio. */
    void bindsAlignmentToAudio();
    /** Checks model confidence and coverage across repeated or deliberately excerpted passages. */
    void flagsAlignmentPassages();
    /** Round-trips clip-relative word times and reviews or retimes the cue through editor commands. */
    void preservesAlignmentMetadata();
    /** Rejects invalid edits atomically and clamps a trim to its neighbouring subtitle. */
    void editsSubtitleEdgesWithoutSourceOffsets();
    /** Places recitation cues at the playhead and preserves the exact end of the preceding cue. */
    void authorsRecitationCuesAtPlayhead();
    /** Keeps recitation cues on the unique Quran lane across authoring and timeline edits. */
    void reservesQuranTrack();
    /** Reuses an available subtitle track and undoes an automatically created track with its cue. */
    void placesOverlappingSubtitlesOnAvailableTracks();
    /** Places only on the requested track and leaves the project intact on rejection. */
    void respectsSelectedSubtitleTrack();
    /** Round-trips an offline verse reference and an unnumbered formula beside free text. */
    void savesOfflineVerseAndFormula();
    /** Keeps Minbar blocks ordered and editable after reopening, and rejects broken references. */
    void roundTripsTranscriptBlocks();
};
