#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Adds a marker at the given time or updates the identified marker. */
bool saveMarker(EditSession &session, const QString &markerId, qint64 timeUs, const QString &name);

/** Removes the identified marker as one undoable edit. */
bool removeMarker(EditSession &session, const QString &markerId);

}
