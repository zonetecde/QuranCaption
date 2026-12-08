#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Adds parsed subtitle cues to a new track in one history operation. */
bool importSubtitles(EditSession &session, const QVariantList &cues);

}
