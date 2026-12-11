#include "timeline/edit/DropCommands.h"
#include "project/session/EditSession.h"
#include "timeline/edit/DropPlanner.h"
#include "timeline/tracks/TrackNames.h"

namespace ProjectData {

bool insertAsset(EditSession &session, const QString &assetId, qint64 atUs)
{
    return dropOnTimeline(session, assetId, true, atUs, {}, {}, {});
}

QVariantMap previewDrop(const EditSession &session, const QString &sourceId, bool fromBin, qint64 atUs,
                                      const QString &trackId, const QString &newTrack, const QVariantList &selection)
{
    const auto result = planDrop(session.currentProject(), sourceId, fromBin, atUs, trackId, newTrack, selection);
    if (result.move.clips.isEmpty())
        return {};
    return {{"clips", result.move.clips}, {"tracks", result.tracks},
            {"trackNames", timelineTrackNames(result.tracks)}, {"targetTrackId", result.targetTrackId},
            {"movingIds", result.movingIds}};
}

bool dropOnTimeline(EditSession &session, const QString &sourceId, bool fromBin, qint64 atUs,
                                  const QString &trackId, const QString &newTrack, const QVariantList &selection)
{
    auto result = planDrop(session.currentProject(), sourceId, fromBin, atUs, trackId, newTrack, selection);
    if (result.move.clips.isEmpty())
        return session.fail(qtTrId("editor.timeline.error"));

    auto project = session.currentProject();
    if (result.tracks != project.value("tracks").toList())
        project["tracks"] = std::move(result.tracks);
    if (result.move.clips != project.value("clips").toList()) {
        project["clips"] = std::move(result.move.clips);
        project["avLinks"] = std::move(result.move.links);
    }
    return session.commitEdit(project);
}

QVariantList previewMove(const EditSession &session, const QString &clipId, qint64 inUs, const QString &trackId)
{
    const auto plan = planMove(session.currentProject(), clipId, inUs, trackId);
    return plan.blocked ? QVariantList{} : plan.clips;
}

bool moveClip(EditSession &session, const QString &clipId, qint64 inUs, const QString &trackId)
{
    auto plan = planMove(session.currentProject(), clipId, inUs, trackId);
    if (plan.blocked || plan.clips.isEmpty())
        return session.fail(qtTrId("editor.timeline.error"));

    auto project = session.currentProject();
    if (plan.clips != project.value("clips").toList()) {
        project["clips"] = std::move(plan.clips);
        project["avLinks"] = std::move(plan.links);
    }
    return session.commitEdit(project);
}

}
