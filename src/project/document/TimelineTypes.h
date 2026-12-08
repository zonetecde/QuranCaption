#pragma once

#include <QVariant>

#include <utility>

namespace ProjectData {

inline constexpr qint64 maxJsonInteger = 9007199254740991;
inline constexpr qint64 minimumClipUs = 1000;
using Span = std::pair<qint64, qint64>;

/** Provides typed timing for the existing lossless clip map. */
struct ClipInterval {
    qint64 in;
    qint64 out;

    /** Reads the half-open timeline interval without changing the source map. */
    static ClipInterval fromClip(const QVariantMap &clip)
    {
        return {clip.value("inUs").toLongLong(), clip.value("outUs").toLongLong()};
    }
};

}
