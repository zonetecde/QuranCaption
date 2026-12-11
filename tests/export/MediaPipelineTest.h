#pragma once

#include <QObject>

class MediaPipelineTest : public QObject
{
    Q_OBJECT

private slots:
    /** Checks elapsed project time and continuity when the monitor rate changes. */
    void changesPreviewSpeedDuringPlayback();
    /** Checks that accelerated preview decodes one audio clip without dropping intervals. */
    void playsContinuousAudioAtDoubleSpeed();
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
    /** Imports a PNG and checks extended stills in the preview, filmstrip and both MP4 encoders. */
    void importsAndExportsStillImage();
};
