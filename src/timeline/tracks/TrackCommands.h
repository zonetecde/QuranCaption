#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Appends an empty track for the given media kind. */
bool addTrack(EditSession &session, const QString &kind);

/** Moves a track one visible row within its media group. */
bool moveTrack(EditSession &session, const QString &trackId, int direction);

/** Deletes a track, its own occurrences, and any links to them. */
bool removeTrack(EditSession &session, const QString &trackId);

/** Saves a nonempty name that differs from every other displayed track name. */
bool renameTrack(EditSession &session, const QString &trackId, const QString &name);

/** Sets whether a track contributes its content to the monitor and export. */
bool setTrackOutputEnabled(EditSession &session, const QString &trackId, bool enabled);

/** Protects a track and its linked occurrences from timeline edits. */
bool setTrackLocked(EditSession &session, const QString &trackId, bool locked);

/** Returns the custom or numbered display name of a track. */
QString trackName(const EditSession &session, const QString &trackId);

}
