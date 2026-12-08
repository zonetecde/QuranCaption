#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Saves or removes the subtitle's free translation for one language. */
bool setSubtitleTranslation(EditSession &session, const QString &clipId, const QString &language, const QString &text);

}
