#include "subtitles/edit/SubtitleCommands.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "project/storage/SubtitlePayload.h"
#include "subtitles/corpus/QuranText.h"

#include <QJsonObject>

namespace ProjectData {

/** Finds the track used by both authoring workflows for new cues. */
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

QString appendSubtitleContent(EditSession &session, const QVariantMap &content, qint64 endUs, qint64 markedStartUs)
{
    const qint64 startUs = markedStartUs >= 0 ? markedStartUs : subtitleAppendStart(session);
    if (endUs <= startUs) {
        session.setErrorMessage(qtTrId("editor.subtitle.playheadAfterStart"));
        return {};
    }
    return saveSubtitleContent(session, {}, content, startUs, endUs);
}

QString saveSubtitleContent(EditSession &session, const QString &clipId, const QVariantMap &content, qint64 inUs, qint64 outUs)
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

    if (!QuranText::isSilence(content) && QuranText::resolve(content).trimmed().isEmpty()) {
        session.setErrorMessage(qtTrId("editor.subtitle.unavailable"));
        return {};
    }

    if (index < 0) {
        auto tracks = project.value("tracks").toList();
        QString trackId = primarySubtitleTrack(tracks);
        if (trackId.isEmpty()) {
            trackId = newId();
            tracks.append(QVariantMap{{"id", trackId}, {"kind", "subtitle"}});
            project["tracks"] = std::move(tracks);
        }
        clip = {{"id", newId()}, {"trackId", trackId}};
    }

    if (isLocked(project.value("tracks").toList(), clip.value("trackId").toString())) {
        session.setErrorMessage(qtTrId("editor.timeline.trackLocked"));
        return {};
    }

    const bool overlaps = std::any_of(clips.cbegin(), clips.cend(), [&](const QVariant &entry) {
        const auto other = entry.toMap();
        return other.value("id").toString() != clipId && other.value("trackId") == clip.value("trackId")
            && inUs < other.value("outUs").toLongLong() && other.value("inUs").toLongLong() < outUs;
    });
    if (overlaps) {
        session.setErrorMessage(qtTrId("editor.subtitle.overlap"));
        return {};
    }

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
