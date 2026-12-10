#pragma once

#include <QJsonValue>
#include <QStringList>
#include <QVariantMap>

namespace AlignmentWord {
struct Reference {
    int surah = 0, ayah = 0, number = 0;
};

/** Reads the one-based word number, including the reserved coordinates of intro formulas. */
inline Reference reference(const QJsonValue &value)
{
    const auto parts = value.toString().split(':');
    if (parts.size() != 3)
        return {};
    bool validSurah = false, validAyah = false;
    const int surah = parts[0].toInt(&validSurah), ayah = parts[1].toInt(&validAyah), number = parts[2].toInt();
    return validSurah && validAyah && surah >= 0 && surah <= 114 && ayah >= 0 && number > 0
        ? Reference{surah, ayah, number} : Reference{};
}

/** Converts nonnegative provider seconds into representable project microseconds. */
inline qint64 microseconds(const QJsonValue &value)
{
    const double seconds = value.toDouble(-1);
    return seconds >= 0 && seconds < 1e10 ? qRound64(seconds * 1000000) : -1;
}

/** Stores one canonical word's observed interval relative to its subtitle. */
inline QVariantMap timing(int number, qint64 startUs, qint64 endUs)
{
    return {{"word", number}, {"startUs", startUs}, {"endUs", endUs}};
}
}
