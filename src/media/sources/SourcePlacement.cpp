#include "SourcePlacement.h"
#include "project/document/TimelineQueries.h"
#include "subtitles/edit/AlignmentProposal.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/ClipSlice.h"
#include "timeline/edit/ClipLinks.h"
#include "timeline/edit/DropPlanner.h"

namespace SourcePlacement {
QVariantList cuesAt(const QVariantMap &source, qint64 atUs)
{
    auto cues = source.value("cues").toList();
    for (auto &entry : cues) {
        auto cue = entry.toMap();
        for (const auto key : {"inUs", "outUs"}) {
            const auto time = cue.value(key).toLongLong();
            cue[key] = time < 0 || time > ProjectData::maxJsonInteger - atUs ? -1 : atUs + time;
        }
        entry = cue;
    }
    return cues;
}

QString finish(QVariantMap &project, QVariantMap asset, const QVariantMap &source, qint64 atUs,
               const QStringList &approvedConflicts, const Drop &target)
{
    QVariantMap credits;
    for (const auto key : {"provider", "sourceId", "sourceUrl", "pageUrl", "author", "variant", "surah",
                           "verseFrom", "verseTo", "reading", "timingProvider", "licenseUrl"})
        if (source.contains(key))
            credits.insert(key, source.value(key));
    asset["source"] = credits;
    if (!source.value("name").toString().isEmpty())
        asset["name"] = source.value("name");
    auto assets = project.value("assets").toList();
    assets.last() = asset;
    project["assets"] = assets;
    if (atUs < 0)
        return {};
    if (!target.project.isEmpty())
        return placeDrop(project, asset, source, atUs, target);

    const auto offset = source.value("sourceInUs").toLongLong();
    auto streams = asset.value("streams").toList();
    QVariantMap audio;
    for (const auto &stream : std::as_const(streams))
        if (stream.toMap().value("kind") == "audio")
            audio = stream.toMap();
    const auto available = audio.value("durationUs").toLongLong() - offset;
    // Container duration can differ from provider timestamps by one or two encoded audio frames.
    constexpr qint64 tailToleranceUs = 100000;
    const auto requested = source.value("durationUs", available).toLongLong();
    const auto length = qMin(requested, available);
    if (offset < 0 || length <= 0 || requested - length > tailToleranceUs)
        return qtTrId("editor.mediaBin.invalidMedia");
    audio["durationUs"] = length;
    audio["startUs"] = 0;
    asset["streams"] = QVariantList{audio};
    assets.last() = asset;
    auto planning = project;
    planning["assets"] = assets;
    auto drop = ProjectData::planBinDrop(planning, asset.value("id").toString(), atUs, {});
    if (drop.movingIds.size() != 1)
        return qtTrId("editor.timeline.error");
    const auto audioId = drop.movingIds.first().toString();
    auto occurrence = drop.move.clips.last().toMap();
    occurrence["sourceInUs"] = offset;
    drop.move.clips.last() = occurrence;
    project["tracks"] = drop.tracks;
    project["clips"] = drop.move.clips;
    if (source.value("cues").toList().isEmpty())
        return {};
    QString error;
    auto cues = cuesAt(source, atUs);
    auto tail = cues.last().toMap();
    const auto limit = atUs + length;
    if (tail.value("outUs").toLongLong() > limit) {
        const auto start = tail.value("inUs").toLongLong();
        if (start >= limit || tail.value("outUs").toLongLong() - limit > tailToleranceUs)
            return qtTrId("editor.subtitle.invalid");
        cues.last() = ProjectData::sliceClip(tail, {start, limit});
    }
    auto proposal = AlignmentProposal::prepare(project, cues, error);
    if (!error.isEmpty())
        return error;
    if (!QSet<QString>(approvedConflicts.begin(), approvedConflicts.end()).contains(proposal.conflicts))
        return qtTrId("segmentation.stale");
    if (!proposal.conflicts.isEmpty()) {
        QVariantList ids;
        for (const auto &id : proposal.conflicts)
            ids.append(id);
        if (ProjectData::editableTargets(project, ids.first().toString(), ids).isEmpty()
            || !ProjectData::eraseClips(project, proposal.conflicts))
            return qtTrId("editor.timeline.trackLocked");
    }
    for (auto &entry : proposal.clips) {
        auto clip = entry.toMap();
        clip["audioClipId"] = audioId;
        entry = clip;
    }
    project["clips"] = project.value("clips").toList() + proposal.clips;
    project["segmentationMode"] = "manual";
    return {};
}
}
