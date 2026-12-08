#include "ClipSlice.h"

namespace ProjectData {

static void splitWordTimes(QVariantMap &left, QVariantMap &right, qint64 delta)
{
    if (!left.contains("words"))
        return;
    QVariantList before;
    QVariantList after;
    for (const QVariant &entry : left.value("words").toList()) {
        const auto word = entry.toMap();
        const qint64 start = word.value("startUs").toLongLong();
        const qint64 end = word.value("endUs").toLongLong();
        if (start < delta) {
            auto part = word;
            part["endUs"] = qMin(end, delta);
            before.append(part);
        }
        if (end > delta) {
            auto part = word;
            part["startUs"] = qMax(0LL, start - delta);
            part["endUs"] = end - delta;
            after.append(part);
        }
    }
    left["words"] = std::move(before);
    right["words"] = std::move(after);
}

QVariantMap retimeMediaClip(QVariantMap clip, ClipInterval interval)
{
    const qint64 in = clip.value("inUs").toLongLong();
    if (interval.in != in)
        clip["sourceInUs"] = clip.value("sourceInUs").toLongLong() + interval.in - in;
    clip["inUs"] = interval.in;
    clip["outUs"] = interval.out;
    return clip;
}

QVariantMap sliceClip(QVariantMap clip, ClipInterval interval)
{
    if (clip.contains("assetId"))
        return retimeMediaClip(std::move(clip), interval);

    const auto original = ClipInterval::fromClip(clip);
    if (clip.contains("words")) {
        auto discarded = clip;
        if (interval.in != original.in)
            splitWordTimes(discarded, clip, interval.in - original.in);
        if (interval.out != original.out)
            splitWordTimes(clip, discarded, interval.out - interval.in);
    }
    clip["inUs"] = interval.in;
    clip["outUs"] = interval.out;
    return clip;
}

}
