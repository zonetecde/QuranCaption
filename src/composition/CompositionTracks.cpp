#include "CompositionTracks.h"

CompositionTracks::CompositionTracks(const QVariantList &tracks)
{
    for (qsizetype i = 0; i < tracks.size(); ++i) {
        const auto track = tracks[i].toMap();
        const QString kind = track.value("kind").toString();
        m_tracks.insert(track.value("id").toString(),
                        {kind, track.value("outputEnabled", true).toBool(), kind == "video" ? i : -1});
    }
}

bool CompositionTracks::enabled(const QString &id) const
{
    return m_tracks.value(id).enabled;
}

QString CompositionTracks::kind(const QString &id) const
{
    return m_tracks.value(id).kind;
}

qsizetype CompositionTracks::videoOrder(const QString &id) const
{
    return m_tracks.value(id).videoOrder;
}

bool CompositionTracks::covers(qsizetype candidate, qsizetype current)
{
    return candidate >= 0 && candidate >= current;
}
