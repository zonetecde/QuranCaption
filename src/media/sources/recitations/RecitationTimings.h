#pragma once

#include <QJsonObject>
#include <QVariantMap>

namespace RecitationTimings {
/** Reads chapter-absolute Listen2Quran markers after verifying their text edition and word identities. */
QVariantList listen(const QJsonObject &timing, const QJsonObject &text, int chapter);
/** Restores chapter-absolute QUA times, selects the requested verses and resolves the audio window. */
QVariantMap qua(const QJsonObject &payload, int chapter, int first, int last, const QVariantMap &options);
/** Selects a range from chapter-absolute cues, retaining opening and closing audio at chapter boundaries. */
QVariantMap excerpt(const QVariantList &cues, int chapter, int first, int last, const QVariantMap &options);
/** Compares the Arabic base letters while accepting vocalization and ornamental script differences. */
bool sameWord(const QString &left, const QString &right);
}
