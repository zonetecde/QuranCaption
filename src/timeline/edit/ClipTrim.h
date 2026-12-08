#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Returns the legal positions and affected clips for an edge. */
QVariantMap trimBounds(const EditSession &session, const QString &clipId, bool fromStart, const QVariantList &selection);

/** Trims an edge, applying the same delta to any companion sharing the edit. */
bool trimClip(EditSession &session, const QString &clipId, bool fromStart, qint64 timeUs, const QVariantList &selection);

}
