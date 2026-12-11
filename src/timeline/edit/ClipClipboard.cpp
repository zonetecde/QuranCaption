#include "timeline/edit/ClipClipboard.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipLinks.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/TrackPlacement.h"
#include "timeline/edit/ClipCommands.h"
#include "project/document/TimelineTypes.h"

namespace ProjectData {

QVariantMap copyClips(const EditSession &session, const QVariantList &selection)
{
    const auto clips = session.currentProject().value("clips").toList();
    const auto targets = withBoundSubtitles(clips, editTargets(session.currentProject(), selection.value(0).toString(), selection));
    if (targets.isEmpty())
        return {};

    QVariantList copied;
    for (const qsizetype index : targets)
        copied.append(clips[index]);
    return {{"projectId", session.currentProject().value("id")}, {"clips", copied},
            {"tracks", session.currentProject().value("tracks")}, {"avLinks", session.currentProject().value("avLinks")}};
}

QVariantList pasteClips(EditSession &session, const QVariantMap &clipboard, qint64 atUs)
{
    auto project = session.currentProject();
    const auto originals = clipboard.value("clips").toList();
    if (originals.isEmpty() || project.isEmpty() || clipboard.value("projectId") != project.value("id"))
        return {};

    auto clips = project.value("clips").toList();
    auto tracks = project.value("tracks").toList();
    const auto sourceTracks = clipboard.value("tracks").toList();
    qint64 firstUs = maxJsonInteger;
    qint64 lastUs = 0;
    for (const auto &entry : originals) {
        const auto clip = entry.toMap();
        const qint64 in = clip.value("inUs").toLongLong();
        const qint64 out = clip.value("outUs").toLongLong();
        if (in < 0 || out <= in || out > maxJsonInteger) {
            session.setErrorMessage(qtTrId("editor.timeline.error"));
            return {};
        }
        firstUs = qMin(firstUs, in);
        lastUs = qMax(lastUs, out);
    }
    const qint64 delta = std::clamp(atUs, qint64{0}, maxJsonInteger - (lastUs - firstUs)) - firstUs;
    QHash<QString, QString> copies;
    for (const auto &entry : originals)
        copies.insert(entry.toMap().value("id").toString(), newId());
    QVariantList ids;
    for (const auto &entry : originals) {
        auto clip = entry.toMap();
        const QString track = clip.value("trackId").toString();
        const QString kind = byId(sourceTracks, track).value("kind").toString();
        const qint64 start = clip.value("inUs").toLongLong() + delta;
        const qint64 end = clip.value("outUs").toLongLong() + delta;
        const QString id = copies.value(clip.value("id").toString());
        const auto audioId = copies.value(clip.take("audioClipId").toString());
        if (!audioId.isEmpty())
            clip["audioClipId"] = audioId;
        clip["id"] = id;
        clip["inUs"] = start;
        clip["outUs"] = end;
        const auto destination = availableTrack(tracks, clips, kind, start, end, track, {}, {}, project.value("quranTrackId").toString());
        if (destination.isEmpty()) {
            session.setErrorMessage(qtTrId("editor.subtitle.quranTrackUnavailable"));
            return {};
        }
        clip["trackId"] = destination;
        clips.append(clip);
        ids.append(id);
    }
    project["clips"] = std::move(clips);
    project["tracks"] = std::move(tracks);
    const auto sourceLinks = clipboard.value("avLinks").toList();
    if (!sourceLinks.isEmpty())
        project["avLinks"] = linksWithCopies(sourceLinks, copies, project.value("avLinks").toList());
    return session.commitEdit(std::move(project)) ? ids : QVariantList{};
}

QVariantList duplicateClips(EditSession &session, const QVariantList &selection, qint64 atUs)
{
    if (!canEditClips(session, selection)) {
        session.setErrorMessage(qtTrId("editor.timeline.error"));
        return {};
    }
    return pasteClips(session, copyClips(session, selection), atUs);
}

}
