#pragma once
#include <QObject>

class VisualProviderTest : public QObject
{
    Q_OBJECT
private slots:
    /** Checks filters against the selected Pexels file. */
    void pexelsRendition();
    /** Checks story video selection and opaque Pinterest pagination. */
    void pinterestStory();
    /** Fills ten matching rows at a time across sparse and previously cached provider pages. */
    void cachedBatches();
    /** Checks dimensions of a scaled Pixabay image. */
    void pixabayScaledPhoto();
    /** Resolves separate audio and validates fragmented video byte ranges. */
    void hlsPlaylists();
    /** Verifies that separated HLS tracks with AAC encoder preroll produce a playable movie. */
    void muxesPrimedAudio();
};
