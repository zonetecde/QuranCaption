#include "timeline/edit/ClipSplit.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipLinks.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/ClipSlice.h"
#include "timeline/edit/SubtitleAudio.h"
#include "project/document/TimelineTypes.h"

#include <QSet>

namespace ProjectData {

/** Expands linked selections and rejects cuts that would leave an unusable piece. */
QList<qsizetype> splitTargets(const QVariantMap &project, const QVariantList &selection, qint64 atUs)
{
    const auto clips = project.value("clips").toList();
    const auto targets = independentCutTargets(clips, editableTargets(project, selection.value(0).toString(), selection));
    const auto tracks = project.value("tracks").toList();
    for (auto index : withBoundSubtitles(clips, targets).sliced(targets.size())) {
        const auto cue = clips[index].toMap();
        if (cue.value("outUs").toLongLong() > atUs && isLocked(tracks, cue.value("trackId").toString()))
            return {};
    }
    for (const qsizetype index : targets) {
        const auto clip = clips[index].toMap();
        const qint64 in = clip.value("inUs").toLongLong();
        const qint64 out = clip.value("outUs").toLongLong();
        const qint64 minimum = clip.contains("assetId") ? minimumClipUs : 1;
        if (atUs < in + minimum || atUs > out - minimum)
            return {};
        if (clip.contains("words") && clip.value("words").metaType() != QMetaType::fromType<QVariantList>())
            return {};

        for (const QVariant &entry : clip.value("words").toList()) {
            const auto word = entry.toMap();
            bool validStart = false;
            bool validEnd = false;
            const qint64 start = word.value("startUs").toLongLong(&validStart);
            const qint64 end = word.value("endUs").toLongLong(&validEnd);
            if (!validStart || !validEnd || start < 0 || end <= start || end > out - in)
                return {};
        }
    }
    return targets;
}

bool canSplitClips(const EditSession &session, const QVariantList &selection, qint64 atUs)
{
    return !splitTargets(session.currentProject(), selection, atUs).isEmpty();
}

bool splitClips(EditSession &session, const QVariantList &selection, qint64 atUs)
{
    auto project = session.currentProject();
    const auto targets = splitTargets(project, selection, atUs);
    if (targets.isEmpty())
        return session.fail(qtTrId("editor.timeline.splitUnavailable"));

    const auto originals = project.value("clips").toList();
    const QSet<qsizetype> selected(targets.cbegin(), targets.cend());
    QVariantList clips;
    QHash<QString, QString> rightIds;
    AudioCuts cuts;
    for (qsizetype index = 0; index < originals.size(); ++index) {
        if (!selected.contains(index)) {
            clips.append(originals[index]);
            continue;
        }
        const auto clip = originals[index].toMap();
        const auto interval = ClipInterval::fromClip(clip);
        auto left = sliceClip(clip, {interval.in, atUs});
        auto right = sliceClip(clip, {atUs, interval.out});
        const QString newClipId = newId();
        rightIds.insert(clip.value("id").toString(), newClipId);
        right["id"] = newClipId;
        if (clip.contains("assetId"))
            cuts.insert(clip.value("id").toString(), {interval, {left, right}});
        clips.append(left);
        clips.append(right);
    }

    if (!applyAudioCuts(project, clips, cuts))
        return session.fail(qtTrId("editor.timeline.trackLocked"));
    project["clips"] = std::move(clips);
    if (project.contains("avLinks")) {
        const auto links = project.value("avLinks").toList();
        project["avLinks"] = linksWithCopies(links, rightIds, links);
    }
    return session.commitEdit(std::move(project));
}

}
