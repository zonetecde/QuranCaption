#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Captures the selected occurrences and linked companions for later pasting. */
QVariantMap copyClips(const EditSession &session, const QVariantList &selection);

/** Inserts copied occurrences at the playhead in their original project. */
QVariantList pasteClips(EditSession &session, const QVariantMap &clipboard, qint64 atUs);

/** Copies selected and linked clips to the playhead without overwriting existing clips. */
QVariantList duplicateClips(EditSession &session, const QVariantList &selection, qint64 atUs);

}
