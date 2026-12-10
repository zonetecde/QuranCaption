#include "subtitles/edit/SubtitleCommands.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "project/storage/SubtitlePayload.h"
#include "subtitles/corpus/QuranText.h"
#include "timeline/edit/TrackPlacement.h"

#include <QJsonObject>

namespace ProjectData {

/** Finds the reference track for the default start of an unmarked cue. */
static QString primarySubtitleTrack(const QVariantList &tracks)
{
    for (const QVariant &entry : tracks) {
        const auto track = entry.toMap();
        if (track.value("kind").toString() == "subtitle")
            return track.value("id").toString();
    }
    return {};
}

QString saveSubtitle(EditSession &session, const QString &clipId, const QString &text, qint64 inUs, qint64 outUs)
{
    const auto existing = byId(session.currentProject().value("clips").toList(), clipId).value("content").toMap();
    auto content = existing.value("kind").toString() == "freeText"
        ? existing : QVariantMap{{"kind", "freeText"}, {"language", "und"}};
    content["text"] = text;
    return saveSubtitleContent(session, clipId, content, inUs, outUs);
}

qint64 subtitleAppendStart(const EditSession &session)
{
    const QString trackId = primarySubtitleTrack(session.currentProject().value("tracks").toList());
    qint64 endUs = 0;
    for (const QVariant &entry : session.currentProject().value("clips").toList()) {
        const auto cue = entry.toMap();
        if (cue.value("trackId").toString() == trackId)
            endUs = qMax(endUs, cue.value("outUs").toLongLong());
    }
    return endUs;
}

QString appendSubtitleContent(EditSession &session, const QVariantMap &content, qint64 endUs, qint64 markedStartUs,
                              const QString &selectedTrackId)
{
    const qint64 startUs = markedStartUs >= 0 ? markedStartUs : subtitleAppendStart(session);
    if (endUs <= startUs) {
        session.setErrorMessage(qtTrId("editor.subtitle.playheadAfterStart"));
        return {};
    }
    return saveSubtitleContent(session, {}, content, startUs, endUs, selectedTrackId);
}

QString saveSubtitleContent(EditSession &session, const QString &clipId, const QVariantMap &content, qint64 inUs, qint64 outUs,
                            const QString &selectedTrackId)
{
    auto project = session.currentProject();
    auto clips = project.value("clips").toList();
    const qsizetype index = indexOfId(clips, clipId);
    auto clip = clips.value(index).toMap();
    if (project.isEmpty() || inUs < 0 || outUs <= inUs || outUs > maxJsonInteger
        || !validSubtitle(QJsonObject{{"content", QJsonObject::fromVariantMap(content)}})
        || (!clipId.isEmpty() && (clip.isEmpty() || clip.contains("assetId")))) {
        session.setErrorMessage(qtTrId("editor.subtitle.invalid"));
        return {};
    }

    const QString kind = content.value("kind").toString();
    if (project.value("initialWorkflow").toString() == "recitation"
        && kind != "quranFragment" && kind != "presetFormula") {
        session.setErrorMessage(qtTrId("editor.subtitle.recitationOnly"));
        return {};
    }

    if (QuranText::resolve(content).trimmed().isEmpty()) {
        session.setErrorMessage(qtTrId("editor.subtitle.unavailable"));
        return {};
    }

    auto tracks = project.value("tracks").toList();
    QString trackId = index < 0 ? selectedTrackId : clip.value("trackId").toString();
    if (trackId.isEmpty()) {
        trackId = availableTrack(tracks, clips, "subtitle", inUs, outUs);
        project["tracks"] = std::move(tracks);
    } else {
        const auto track = byId(tracks, trackId);
        if (track.value("kind").toString() != "subtitle") {
            session.setErrorMessage(qtTrId("editor.subtitle.selectSubtitleTrack"));
            return {};
        }
        if (track.value("locked").toBool()) {
            session.setErrorMessage(index < 0 ? qtTrId("editor.subtitle.selectedTrackLocked") : qtTrId("editor.timeline.trackLocked"));
            return {};
        }
        if (availableTrack(tracks, clips, "subtitle", inUs, outUs, trackId, clipId) != trackId) {
            session.setErrorMessage(index < 0 ? qtTrId("editor.subtitle.selectedTrackOccupied") : qtTrId("editor.subtitle.overlap"));
            return {};
        }
    }

    if (index < 0)
        clip = {{"id", newId()}, {"trackId", trackId}};
    clip["content"] = content;
    clip["inUs"] = inUs;
    clip["outUs"] = outUs;
    if (index < 0)
        clips.append(clip);
    else
        clips[index] = clip;
    project["clips"] = std::move(clips);
    return session.commitEdit(std::move(project)) ? clip.value("id").toString() : QString{};
}

}
