#pragma once

#include <QObject>

class MediaPipelineTest : public QObject
{
    Q_OBJECT

private slots:
    /** Compares the selected video and source offsets on either side of a cut. */
    void compositionAgreesAtLayerBoundaries();
    /** Checks that active tracks overlay independently at their default position. */
    void rendersOverlappingSubtitleTracks();
    /** Round-trips SubRip and verifies local WebVTT and chapter publication. */
    void writesTimedTextAndChapters();
    /** Keeps an existing local output if the writer aborts before commit. */
    void preservesLocalOutputOnAbort();
    /** Exercises the real import, playback, thumbnails, and MP4 publication paths. */
    void importsPreviewsAndExportsMedia();
};
