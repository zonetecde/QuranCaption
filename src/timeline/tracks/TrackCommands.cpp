#include "timeline/tracks/TrackCommands.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipLinks.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/tracks/TrackNames.h"

#include <QSet>

namespace ProjectData {

/** Saves one optional track flag while keeping default values implicit. */
static bool setTrackFlag(EditSession &session, const QString &trackId, const QString &flag, bool value, bool defaultValue)
{
    auto project = session.currentProject();
    auto tracks = project.value("tracks").toList();
    const qsizetype index = indexOfId(tracks, trackId);
    if (index < 0)
        return session.fail(qtTrId("editor.timeline.error"));
    auto track = tracks[index].toMap();
    if (track.value(flag, defaultValue).toBool() == value)
        return true;
    if (value == defaultValue)
        track.remove(flag);
    else
        track[flag] = value;
    tracks[index] = track;
    project["tracks"] = std::move(tracks);
    return session.commitEdit(std::move(project));
}

bool addTrack(EditSession &session, const QString &kind)
{
    if (session.currentProject().isEmpty() || (kind != "video" && kind != "audio" && kind != "subtitle"))
        return session.fail(qtTrId("editor.timeline.error"));
    auto project = session.currentProject();
    auto tracks = project.value("tracks").toList();
    tracks.append(QVariantMap{{"id", newId()}, {"kind", kind}});
    project["tracks"] = std::move(tracks);
    return session.commitEdit(project);
}

bool moveTrack(EditSession &session, const QString &trackId, int direction)
{
    auto project = session.currentProject();
    auto tracks = project.value("tracks").toList();
    const qsizetype index = indexOfId(tracks, trackId);
    if (index < 0 || (direction != -1 && direction != 1) || isLocked(tracks, trackId))
        return session.fail(qtTrId("editor.timeline.error"));

    const QString kind = tracks[index].toMap().value("kind").toString();
    // Higher visual layers draw later, while audio tracks are displayed in manifest order.
    const qsizetype step = kind == "audio" ? direction : -direction;
    for (qsizetype next = index + step; next >= 0 && next < tracks.size(); next += step) {
        if (tracks[next].toMap().value("kind").toString() != kind)
            continue;
        if (tracks[next].toMap().value("locked").toBool())
            return false;
        tracks.swapItemsAt(index, next);
        project["tracks"] = std::move(tracks);
        return session.commitEdit(project);
    }
    return false;
}

bool removeTrack(EditSession &session, const QString &trackId)
{
    auto project = session.currentProject();
    if (!trackId.isEmpty() && project.value("quranTrackId") == trackId)
        return session.fail(qtTrId("editor.subtitle.quranTrackRequired"));
    auto tracks = project.value("tracks").toList();
    const qsizetype index = indexOfId(tracks, trackId);
    if (index < 0 || isLocked(tracks, trackId))
        return session.fail(qtTrId("editor.timeline.error"));

    const auto clips = project.value("clips").toList();
    QSet<QString> removed;
    for (const auto &entry : clips) {
        const auto clip = entry.toMap();
        if (clip.value("trackId").toString() != trackId)
            continue;
        const QString id = clip.value("id").toString();
        if (editableTargets(project, id).isEmpty())
            return session.fail(qtTrId("editor.timeline.trackLocked"));
        removed.insert(id);
    }
    if (!eraseClips(project, removed))
        return session.fail(qtTrId("editor.timeline.trackLocked"));
    tracks.removeAt(index);
    project["tracks"] = std::move(tracks);
    return session.commitEdit(project);
}

bool renameTrack(EditSession &session, const QString &trackId, const QString &name)
{
    auto project = session.currentProject();
    auto tracks = project.value("tracks").toList();
    const qsizetype index = indexOfId(tracks, trackId);
    const QString trimmed = name.trimmed();
    if (index < 0 || trimmed.isEmpty())
        return session.fail(qtTrId("editor.timeline.error"));

    const auto names = timelineTrackNames(tracks);
    for (auto it = names.cbegin(); it != names.cend(); ++it) {
        if (it.key() != trackId && it.value().toString().compare(trimmed, Qt::CaseInsensitive) == 0)
            return session.fail(qtTrId("editor.timeline.error"));
    }
    if (names.value(trackId) == trimmed)
        return session.commitEdit(project);

    auto track = tracks[index].toMap();
    track["name"] = trimmed;
    tracks[index] = track;
    project["tracks"] = std::move(tracks);
    return session.commitEdit(project);
}

bool setTrackOutputEnabled(EditSession &session, const QString &trackId, bool enabled)
{
    return setTrackFlag(session, trackId, QStringLiteral("outputEnabled"), enabled, true);
}

bool setTrackLocked(EditSession &session, const QString &trackId, bool locked)
{
    return setTrackFlag(session, trackId, QStringLiteral("locked"), locked, false);
}

QString trackName(const EditSession &session, const QString &trackId)
{
    return timelineTrackNames(session.currentProject().value("tracks").toList()).value(trackId).toString();
}

}
