#pragma once

#include <QHash>
#include <QVariant>

/** Provides one interpretation of timeline track visibility and visual stacking. */
class CompositionTracks
{
public:
    /** Indexes the track list in ascending visual order. */
    explicit CompositionTracks(const QVariantList &tracks);
    /** Indicates whether this track contributes to the composition (default enabled). */
    bool enabled(const QString &id) const;
    /** Returns the kind stored on this track. */
    QString kind(const QString &id) const;
    /** Returns the visual order of a video track, or -1 for other tracks. */
    qsizetype videoOrder(const QString &id) const;
    /** Identifies whether a video can replace the current topmost picture. */
    static bool covers(qsizetype candidate, qsizetype current);

private:
    struct Track {
        QString kind;
        bool enabled = true;
        qsizetype videoOrder = -1;
    };
    QHash<QString, Track> m_tracks;
};
