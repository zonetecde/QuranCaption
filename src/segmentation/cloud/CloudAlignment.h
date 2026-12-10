#pragma once

#include <QVariantList>

class QJsonObject;

namespace CloudAlignment {
/** Converts a Quranic Universal Aligner result into ordered editable ranges. */
QVariantList cues(const QJsonObject &result);
}
