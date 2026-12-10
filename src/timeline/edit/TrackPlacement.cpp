#include "TrackPlacement.h"
#include "project/document/TimelineQueries.h"

namespace ProjectData {

QStringList tracksForMove(const QVariantList &tracks, const QString &source, const QString &destination)
{
    if (destination.isEmpty() || destination == source)
        return {};
    const auto kind = byId(tracks, source).value("kind");
    QStringList sameKind;
    for (const auto &entry : tracks) {
        const auto track = entry.toMap();
        if (track.value("kind") == kind)
            sameKind.append(track.value("id").toString());
    }
    return sameKind;
}

QString offsetTrack(const QVariantList &tracks, const QStringList &sameKindTracks, const QString &previous,
                    qsizetype offset)
{
    const qsizetype row = sameKindTracks.indexOf(previous);
    if (row < 0)
        return previous;
    const QString destination = sameKindTracks.value(row + offset);
    return isLocked(tracks, destination) ? QString{} : destination;
}

QString availableTrack(QVariantList &tracks, const QVariantList &clips, const QString &kind,
                       qint64 in, qint64 out, const QString &preferred, const QString &editing,
                       const QString &newTrackId, const QString &reservedTrackId)
{
    QSet<QString> occupied;
    for (const auto &entry : clips) {
        const auto clip = entry.toMap();
        if (clip.value("id").toString() != editing && clip.value("inUs").toLongLong() < out
            && in < clip.value("outUs").toLongLong())
            occupied.insert(clip.value("trackId").toString());
    }
    const auto preferredTrack = byId(tracks, preferred);
    if (!preferredTrack.isEmpty() && preferredTrack.value("kind").toString() == kind
        && !occupied.contains(preferred) && !preferredTrack.value("locked").toBool())
        return preferred;
    if (!reservedTrackId.isEmpty() && preferred == reservedTrackId)
        return {};
    for (const auto &entry : std::as_const(tracks)) {
        const auto track = entry.toMap();
        const QString id = track.value("id").toString();
        if (id != reservedTrackId && track.value("kind").toString() == kind && !occupied.contains(id) && !track.value("locked").toBool())
            return id;
    }
    const QString id = newTrackId.isEmpty() ? newId() : newTrackId;
    tracks.append(QVariantMap{{"id", id}, {"kind", kind}});
    return id;
}

}
