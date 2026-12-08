#pragma once

#include "project/document/TimelineTypes.h"
#include <QJsonArray>

namespace ProjectData {

/** Checks that cue intervals on each subtitle track do not overlap. */
bool validSubtitleSpacing(QHash<QString, QList<Span>> tracks);

/** Recognizes the language tags used by free text and free translations. */
bool validLanguage(const QString &tag);

/** Validates text payload structure without requiring the referenced corpus to be installed. */
bool validSubtitle(const QJsonObject &clip);

}
