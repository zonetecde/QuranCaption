#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Reports whether every selected or linked occurrence can be edited. */
bool canEditClips(const EditSession &session, const QVariantList &selection);

/** Deletes an occurrence and its linked companion, if any. */
bool removeClip(EditSession &session, const QString &clipId);

/** Deletes the selected occurrences and all of their linked companions. */
bool removeClips(EditSession &session, const QVariantList &selection);

}
