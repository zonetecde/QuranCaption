#include "ClipSlice.h"

namespace ProjectData {

void reviewSubtitleContent(QVariantMap &clip, const QVariantMap &content)
{
    clip.remove("reviewIssue");
    clip.remove("reviewed");
    const auto original = clip.value("content").toMap();
    if (original == content)
        return;
    clip.remove("confidence");
    const auto timings = clip.take("words").toList();
    if (timings.isEmpty() || content.value("kind") != "quranFragment")
        return;
    for (const auto key : {"kind", "corpusVersion", "reading", "surah", "ayah"})
        if (original.value(key) != content.value(key))
            return;
    const int first = content.value("firstWord").toInt(), last = content.value("lastWord").toInt();
    QVariantList retained;
    for (const auto &entry : timings) {
        auto timing = entry.toMap();
        const int word = original.value("firstWord").toInt() + timing.value("unit").toInt();
        if (first <= word && word <= last) {
            timing["unit"] = word - first;
            retained.append(timing);
        }
    }
    if (!retained.isEmpty())
        clip.insert("words", retained);
}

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
