#include "subtitles/edit/SubtitleCommands.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "project/storage/SubtitlePayload.h"
#include "subtitles/corpus/QuranText.h"
#include "timeline/edit/ClipSlice.h"
#include "timeline/edit/SubtitleAudio.h"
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
    const auto project = session.currentProject();
    const QString trackId = project.contains("quranTrackId") ? project.value("quranTrackId").toString()
        : primarySubtitleTrack(project.value("tracks").toList());
    qint64 endUs = 0;
    for (const QVariant &entry : session.currentProject().value("clips").toList()) {
        const auto cue = entry.toMap();
        if (cue.value("trackId").toString() == trackId)
            endUs = qMax(endUs, cue.value("outUs").toLongLong());
    }
    return endUs;
}

QString subtitlePlacement(const QVariantMap &project, QVariantList &tracks, qint64 inUs, qint64 outUs,
                          const QString &requested, const QString &editing, const QString &newTrackId)
{
    if (project.isEmpty() || inUs < 0 || outUs <= inUs || outUs > maxJsonInteger)
        return {};
    const QString reserved = project.value("quranTrackId").toString();
    const QString target = reserved.isEmpty() ? requested : reserved;
    const QString id = availableTrack(tracks, project.value("clips").toList(), "subtitle",
                                      inUs, outUs, target, editing, newTrackId, reserved);
    return target.isEmpty() || target == id ? id : QString{};
}

QString appendSubtitleContent(EditSession &session, const QVariantMap &content, qint64 endUs, qint64 markedStartUs,
                              const QString &selectedTrackId)
{
    const qint64 startUs = markedStartUs >= 0 ? markedStartUs : subtitleAppendStart(session);
    if (endUs <= startUs) {
        session.setErrorMessage(qtTrId("editor.subtitle.playheadAfterStart"));
        return {};
    }
    return saveSubtitleContent(session, {}, content, startUs, endUs, selectedTrackId, true);
}

QString saveSubtitleContent(EditSession &session, const QString &clipId, const QVariantMap &content, qint64 inUs, qint64 outUs,
                            const QString &selectedTrackId, bool bindAudio)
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
        && !isRecitationContent(kind)) {
        session.setErrorMessage(qtTrId("editor.subtitle.recitationOnly"));
        return {};
    }

    if (QuranText::resolve(content).trimmed().isEmpty()) {
        session.setErrorMessage(qtTrId("editor.subtitle.unavailable"));
        return {};
    }

    auto tracks = project.value("tracks").toList();
    const QString requested = index < 0 ? selectedTrackId : clip.value("trackId").toString();
    const QString trackId = subtitlePlacement(project, tracks, inUs, outUs, requested, clipId);
    if (trackId.isEmpty()) {
        const auto track = byId(tracks, requested);
        if (project.contains("quranTrackId"))
            session.setErrorMessage(qtTrId("editor.subtitle.quranTrackUnavailable"));
        else if (track.value("kind").toString() != "subtitle")
            session.setErrorMessage(qtTrId("editor.subtitle.selectSubtitleTrack"));
        else if (track.value("locked").toBool())
            session.setErrorMessage(index < 0 ? qtTrId("editor.subtitle.selectedTrackLocked") : qtTrId("editor.timeline.trackLocked"));
        else
            session.setErrorMessage(index < 0 ? qtTrId("editor.subtitle.selectedTrackOccupied") : qtTrId("editor.subtitle.overlap"));
        return {};
    }
    project["tracks"] = std::move(tracks);

    if (index < 0)
        clip = {{"id", newId()}, {"trackId", trackId}};
    else {
        reviewSubtitleContent(clip, content);
        if (outUs - inUs != clip.value("outUs").toLongLong() - clip.value("inUs").toLongLong())
            clip = sliceClip(std::move(clip), {inUs, outUs});
    }
    clip["content"] = content;
    clip["inUs"] = inUs;
    clip["outUs"] = outUs;
    if (index < 0) {
        QVariantList added{clip};
        if (bindAudio)
            bindNewSubtitles(added, clips, project.value("tracks").toList());
        clips.append(added);
    } else {
        clips[index] = clip;
    }
    project["clips"] = std::move(clips);
    return session.commitEdit(std::move(project)) ? clip.value("id").toString() : QString{};
}

}
