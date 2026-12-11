#include "timeline/edit/ClipTrim.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/TrackPlacement.h"
#include "project/document/TimelineTypes.h"
#include "timeline/edit/ClipSlice.h"
#include "timeline/edit/SubtitleAudio.h"

#include <QSet>

namespace ProjectData {

/** Keeps one independently cut right edge per selected group without breaking a link. */
QList<qsizetype> trimTargets(const QVariantMap &project, const QVariantList &clips,
                            const QString &clipId, bool fromStart, const QVariantList &selection)
{
    const auto editable = editableTargets(project, clipId, selection);
    if (fromStart || editable.isEmpty())
        return independentCutTargets(clips, editable, true);

    QList<qsizetype> targets;
    QSet<qsizetype> seen;
    auto representatives = selection;
    representatives.prepend(clipId);
    for (const auto &entry : representatives) {
        const auto group = editTargets(project, entry.toString());
        if (group.isEmpty())
            return {};
        if (seen.contains(group.first()))
            continue;
        const auto edge = clips[group.first()].toMap().value("outUs");
        for (const qsizetype index : group) {
            seen.insert(index);
            if (clips[index].toMap().value("outUs") == edge)
                targets.append(index);
        }
    }
    return independentCutTargets(clips, targets, true);
}

/** Returns the common range of legal edge deltas for a clip and its linked companion. */
std::pair<qint64, qint64> trimDeltas(const QVariantMap &project, const QVariantList &clips,
                                    const QList<qsizetype> &targets, bool fromStart)
{
    qint64 lower = -maxJsonInteger;
    qint64 upper = maxJsonInteger;
    for (const qsizetype index : targets) {
        const auto clip = clips[index].toMap();
        const qint64 in = clip.value("inUs").toLongLong();
        const qint64 out = clip.value("outUs").toLongLong();
        const qint64 duration = out - in;
        if (!clip.contains("assetId")) {
            lower = std::max(lower, fromStart ? -in : 1 - duration);
            upper = std::min(upper, fromStart ? duration - 1 : maxJsonInteger - out);
            for (const auto &entry : clips) {
                const auto neighbour = entry.toMap();
                if (neighbour.value("trackId") != clip.value("trackId"))
                    continue;
                const qint64 start = neighbour.value("inUs").toLongLong();
                const qint64 end = neighbour.value("outUs").toLongLong();
                if (fromStart && end <= in)
                    lower = std::max(lower, end - in);
                else if (!fromStart && start >= out)
                    upper = std::min(upper, start - out);
            }
            continue;
        }
        const qint64 source = clip.value("sourceInUs").toLongLong();
        const bool still = isStillImage(project, clip.value("assetId").toString());
        if (fromStart) {
            lower = std::max(lower, still ? -in : -std::min(in, source));
            upper = std::min(upper, duration - minimumClipUs);
        } else {
            lower = std::max(lower, minimumClipUs - duration);
            const qint64 remaining = still ? maxJsonInteger - out : sourceDuration(project, clip) - source - duration;
            upper = std::min(upper, std::min(remaining, maxJsonInteger - out));
        }
    }
    return {lower, upper};
}

QVariantMap trimBounds(const EditSession &session, const QString &clipId, bool fromStart, const QVariantList &selection)
{
    const auto clips = session.currentProject().value("clips").toList();
    const auto targets = trimTargets(session.currentProject(), clips, clipId, fromStart, selection);
    if (targets.isEmpty())
        return {};

    const auto [lower, upper] = trimDeltas(session.currentProject(), clips, targets, fromStart);
    const qint64 edge = clips[targets.first()].toMap().value(fromStart ? "inUs" : "outUs").toLongLong();
    QVariantList clipIds;
    for (const qsizetype index : targets)
        clipIds.append(clips[index].toMap().value("id"));
    return {{"minUs", edge + lower}, {"maxUs", edge + upper}, {"clipIds", clipIds}};
}

bool trimClip(EditSession &session, const QString &clipId, bool fromStart, qint64 timeUs, const QVariantList &selection)
{
    auto project = session.currentProject();
    auto tracks = project.value("tracks").toList();
    auto clips = project.value("clips").toList();
    const auto targets = trimTargets(project, clips, clipId, fromStart, selection);
    if (targets.isEmpty())
        return session.fail(qtTrId("editor.timeline.error"));

    const QString edge = fromStart ? "inUs" : "outUs";
    const qint64 oldTime = clips[targets.first()].toMap().value(edge).toLongLong();
    const auto [lower, upper] = trimDeltas(project, clips, targets, fromStart);
    const qint64 requested = std::clamp(timeUs, qint64{0}, maxJsonInteger) - oldTime;
    const qint64 delta = std::clamp(requested, lower, upper);
    if (delta == 0)
        return session.commitEdit(project);
    AudioCuts cuts;
    for (const qsizetype index : targets) {
        auto clip = clips[index].toMap();
        const bool media = clip.contains("assetId");
        const auto original = ClipInterval::fromClip(clip);
        auto interval = original;
        (fromStart ? interval.in : interval.out) += delta;
        clip = sliceClip(std::move(clip), interval);
        if (media && isStillImage(project, clip.value("assetId").toString())) clip["sourceInUs"] = 0;
        if (media && (fromStart ? delta < 0 : delta > 0)) {
            const QString current = clip.value("trackId").toString();
            const QString kind = byId(tracks, current).value("kind").toString();
            clip["trackId"] = availableTrack(tracks, clips, kind, clip.value("inUs").toLongLong(),
                                             clip.value("outUs").toLongLong(), current, clip.value("id").toString());
        }
        if (media)
            cuts.insert(clip.value("id").toString(), {original, {clip}});
        clips[index] = clip;
    }
    if (!applyAudioCuts(project, clips, cuts))
        return session.fail(qtTrId("editor.timeline.trackLocked"));
    project["tracks"] = tracks;
    project["clips"] = clips;
    return session.commitEdit(project);
}

}
