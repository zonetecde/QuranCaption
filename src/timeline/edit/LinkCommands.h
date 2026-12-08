#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Returns the available link action for a selection, or an empty string. */
QString clipLinkAction(const EditSession &session, const QVariantList &selection);

/** Links the selection together or removes its existing common link. */
bool toggleClipLink(EditSession &session, const QVariantList &selection);

/** Removes the occurrence's link while retaining its clips. */
bool unlinkClip(EditSession &session, const QString &clipId);

}
