#include "RecitationTimings.h"
#include "segmentation/AlignmentSettings.h"
#include "subtitles/corpus/QuranCatalog.h"

QVariantMap RecitationTimings::excerpt(const QVariantList &cues, int chapter, int first, int last,
                                      const QVariantMap &options)
{
    const int maximum = QuranCatalog::ayahCount(chapter);
    if (first < 1 || last < first || last > maximum)
        return {};
    QVariantList selected;
    bool started = false, ended = false;
    for (const auto &entry : cues) {
        const auto cue = entry.toMap();
        const int ayah = cue.value("ayah").toInt();
        const bool include = cue.contains("formulaId")
            ? (!started ? first == 1 : last == maximum)
            : (cue.value("surah").toInt() == chapter && ayah >= first && ayah <= last);
        if (!include) {
            if (started) ended = true;
            continue;
        }
        // A single audio excerpt cannot remove an intervening out-of-range recitation.
        if (ended) return {};
        if (!cue.contains("formulaId")) started = true;
        selected.append(cue);
    }
    if (!started)
        return {};
    const qint64 start = first == 1 ? 0 : selected.first().toMap().value("inUs").toLongLong();
    const qint64 duration = selected.last().toMap().value("outUs").toLongLong() - start;
    for (auto &entry : selected) {
        auto cue = entry.toMap();
        for (auto key : {"inUs", "outUs"})
            cue[key] = cue.value(key).toLongLong() - start;
        entry = cue;
    }
    const auto settings = AlignmentSettings::from(options);
    QVariantMap source{{"sourceInUs", start}, {"cues", settings.timed(selected, true, duration)}};
    if (last != maximum)
        source.insert("durationUs", duration);
    return source;
}
