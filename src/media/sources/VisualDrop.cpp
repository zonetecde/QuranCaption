#include "SourcePlacement.h"

#include "media/import/StillImage.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/DropCommands.h"
#include "timeline/edit/DropPlanner.h"
#include <algorithm>
#include <cmath>

namespace SourcePlacement {

bool isVisual(const QVariantMap &source)
{
    const auto type = source.value("type").toString();
    return type == "photo" || type == "video";
}

QVariantMap previewDrop(QVariantMap project, const QVariantMap &source, qint64 atUs,
                        const QString &trackId, const QString &newTrack)
{
    if (project.isEmpty() || !isVisual(source) || source.value("sourceId").toString().isEmpty())
        return {};
    qint64 duration = StillImage::defaultDurationUs;
    const auto seconds = source.value("duration").toDouble();
    if (source.value("type") == "video" && seconds > 0) {
        if (!std::isfinite(seconds) || seconds > ProjectData::maxJsonInteger / 1000000.0)
            return {};
        duration = qMax(ProjectData::minimumClipUs, qRound64(seconds * 1000000));
    }
    const auto id = ProjectData::timelineId(project.value("id").toString(),
        "visual-drop:" + source.value("provider").toByteArray() + ':' + source.value("sourceId").toByteArray());
    const QVariantMap stream{{"kind", "video"}, {"index", 0}, {"durationUs", duration}};
    auto assets = project.value("assets").toList();
    assets.append(QVariantMap{{"id", id}, {"streams", QVariantList{stream}}});
    project["assets"] = assets;
    return ProjectData::describeDrop(ProjectData::planDrop(project, id, true, atUs, trackId, newTrack, {}));
}

QString placeDrop(QVariantMap &project, const QVariantMap &asset, const QVariantMap &source, qint64 atUs, const Drop &drop)
{
    for (const auto key : {"id", "tracks", "clips", "avLinks"}) {
        if (drop.project.value(key) != project.value(key))
            return qtTrId("media.source.dropChanged");
    }
    const auto streams = asset.value("streams").toList();
    const bool hasVideo = std::any_of(streams.cbegin(), streams.cend(), [](const QVariant &entry) {
        return entry.toMap().value("kind") == "video";
    });
    if (!hasVideo || asset.value("stillImage").toBool() != (source.value("type") == "photo"))
        return qtTrId("editor.mediaBin.invalidMedia");
    const auto id = asset.value("id").toString();
    auto plan = ProjectData::planDrop(project, id, true, atUs, drop.trackId, drop.newTrack, {});
    return ProjectData::applyDrop(project, std::move(plan)) ? QString{} : qtTrId("editor.timeline.error");
}

}
