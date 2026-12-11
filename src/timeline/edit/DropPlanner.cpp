#include "DropPlanner.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/TrackPlacement.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/Overwrite.h"

namespace ProjectData {

MovePlan planMove(const QVariantMap &project, const QString &clipId, qint64 inUs, const QString &trackId,
                  const QVariantList &selection)
{
    const auto tracks = project.value("tracks").toList();
    const auto clips = project.value("clips").toList();
    const auto targets = moveTargets(project, clipId, selection);
    if (targets.isEmpty())
        return {};

    const auto selected = clips[targets.first()].toMap();
    const QString currentTrack = selected.value("trackId").toString();
    const auto kind = byId(tracks, currentTrack).value("kind");
    if (!trackId.isEmpty() && (byId(tracks, trackId).value("kind") != kind || isLocked(tracks, trackId)))
        return {};

    qint64 earliest = maxJsonInteger;
    qint64 latest = 0;
    for (const qsizetype i : targets) {
        const auto clip = clips[i].toMap();
        earliest = std::min(earliest, clip.value("inUs").toLongLong());
        latest = std::max(latest, clip.value("outUs").toLongLong());
    }

    const qint64 request = std::clamp(inUs, qint64{0}, maxJsonInteger) - selected.value("inUs").toLongLong();
    const qint64 delta = std::clamp(request, -earliest, maxJsonInteger - latest);
    if (delta == 0 && (trackId.isEmpty() || trackId == currentTrack))
        return {clips, project.value("avLinks").toList()};

    const auto sameKindTracks = tracksForMove(tracks, currentTrack, trackId);
    const auto trackDelta = sameKindTracks.indexOf(trackId) - sameKindTracks.indexOf(currentTrack);

    QHash<QString, QVariantMap> moved;
    OverwriteSpans overwritten;
    const auto quranTrack = project.value("quranTrackId").toString();
    for (const qsizetype i : targets) {
        auto clip = clips[i].toMap();
        const QString previous = clip.value("trackId").toString();
        const QString destination = offsetTrack(tracks, sameKindTracks, previous, trackDelta);
        if (destination.isEmpty() || (previous == quranTrack) != (destination == quranTrack))
            return {};
        const auto interval = ClipInterval::fromClip(clip);
        const qint64 in = interval.in + delta;
        const qint64 out = interval.out + delta;
        clip["inUs"] = in;
        clip["outUs"] = out;
        clip["trackId"] = destination;
        moved.insert(clip.value("id").toString(), clip);
        if (delta != 0 || destination != previous)
            overwritten[destination].append({in, out});
    }

    return canOverwrite(project, moved, overwritten) ? overwriteClips(project, moved, overwritten) : MovePlan{};
}

DropPlan planDrop(QVariantMap project, const QString &sourceId, bool fromBin, qint64 atUs,
                  const QString &trackId, const QString &newTrack, const QVariantList &selection)
{
    QString destination = trackId;
    auto tracks = project.value("tracks").toList();
    if (!newTrack.isEmpty()) {
        const bool above = newTrack.endsWith("Above");
        if (!trackId.isEmpty() || (!above && !newTrack.endsWith("Below")))
            return {};
        const QString kind = newTrack.chopped(5);
        const bool topFirst = kind == "audio";
        if (!topFirst && kind != "video" && kind != "subtitle")
            return {};
        const QByteArray seed = "drop-track:" + newTrack.toLatin1() + ':' + project.value("revision").toByteArray();
        destination = timelineId(sourceId, seed);
        const QVariantMap track{{"id", destination}, {"kind", kind}};
        auto position = tracks.size();
        // Audio lanes render in manifest order; video and subtitle lanes render in reverse.
        if (above == topFirst) {
            const auto firstOfKind = std::find_if(tracks.cbegin(), tracks.cend(), [&kind](const QVariant &entry) {
                return entry.toMap().value("kind").toString() == kind;
            });
            position = std::distance(tracks.cbegin(), firstOfKind);
        }
        tracks.insert(position, track);
        project["tracks"] = tracks;
    }

    if (fromBin)
        return planBinDrop(project, sourceId, atUs, destination);
    if (destination.isEmpty())
        return {};
    auto move = planMove(project, sourceId, atUs, destination, selection);
    if (move.blocked || move.clips.isEmpty())
        return {};
    QVariantList movingIds;
    const auto clips = project.value("clips").toList();
    for (const qsizetype index : moveTargets(project, sourceId, selection))
        movingIds.append(clips[index].toMap().value("id"));
    return {std::move(move), tracks, movingIds, destination};
}

}
