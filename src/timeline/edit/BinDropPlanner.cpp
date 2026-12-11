#include "timeline/edit/DropPlanner.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/TrackPlacement.h"
#include "timeline/edit/Overwrite.h"

namespace ProjectData {

/** Plans a bin insertion, optionally overwriting the destination of its matching stream. */
DropPlan planBinDrop(const QVariantMap &project, const QString &assetId, qint64 atUs, const QString &destination)
{
    const auto asset = byId(project.value("assets").toList(), assetId);
    if (asset.isEmpty() || atUs < 0 || atUs > maxJsonInteger)
        return {};

    DropPlan result;
    result.tracks = project.value("tracks").toList();
    result.targetTrackId = destination;
    const QString targetKind = byId(result.tracks, destination).value("kind").toString();
    if (!destination.isEmpty() && (targetKind.isEmpty() || isLocked(result.tracks, destination)))
        return {};

    const auto clips = project.value("clips").toList();
    const auto streams = asset.value("streams").toList();
    const QByteArray revision = project.value("revision").toByteArray();
    QHash<QString, QString> inserted;
    QVariantList insertedClips;
    OverwriteSpans overwritten;
    for (const QString &kind : {QStringLiteral("video"), QStringLiteral("audio")}) {
        for (const auto &entry : streams) {
            const auto stream = entry.toMap();
            if (stream.value("kind").toString() != kind)
                continue;
            const qint64 start = atUs + stream.value("startUs").toLongLong();
            const qint64 end = start + stream.value("durationUs").toLongLong();
            if (start < atUs || end > maxJsonInteger)
                return {};
            const QByteArray suffix = kind.toLatin1() + ':' + revision;
            const QString id = timelineId(assetId, "drop-clip:" + suffix);
            const QString track = kind == targetKind ? destination
                : availableTrack(result.tracks, clips, kind, start, end, {}, {},
                                 timelineId(assetId, "drop-auto-track:" + suffix));
            if (kind == targetKind)
                overwritten[destination].append({start, end});
            if (result.targetTrackId.isEmpty())
                result.targetTrackId = track;
            insertedClips.append(QVariantMap{{"id", id}, {"trackId", track}, {"assetId", assetId},
                                             {"streamIndex", stream.value("index")},
                                             {"inUs", start}, {"outUs", end}, {"sourceInUs", 0}});
            inserted.insert(kind, id);
            result.movingIds.append(id);
            break;
        }
    }

    if ((!targetKind.isEmpty() && !inserted.contains(targetKind)) || !canOverwrite(project, {}, overwritten))
        return {};
    result.move = overwritten.isEmpty()
        ? MovePlan{clips, project.value("avLinks").toList()} : overwriteClips(project, {}, overwritten);
    if (result.move.blocked)
        return {};
    result.move.clips.append(insertedClips);
    if (inserted.size() == 2) {
        result.move.links.append(QVariantMap{{"id", timelineId(assetId, "drop-link:" + revision)},
                                            {"audioClipId", inserted.value("audio")},
                                            {"videoClipId", inserted.value("video")}});
    }
    return result;
}

}
