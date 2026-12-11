#include "RecitationTimings.h"
#include "segmentation/AlignmentWord.h"
#include "segmentation/cloud/CloudAlignment.h"
#include "subtitles/corpus/QuranCatalog.h"
#include <QJsonArray>
#include <QUrlQuery>

namespace {
/** Checks the projected word coordinates and spelling against the edition used by AlignmentProposal. */
bool matchesEdition(const QJsonArray &segments, int chapter)
{
    QHash<int, QStringList> verses;
    for (const auto &value : segments) {
        const auto segment = value.toObject();
        if (segment.value("kind") != "quran" || !segment.value("special_type").toString().isEmpty())
            continue;
        const auto words = segment.value("words").toArray();
        if (words.isEmpty()) return false;
        for (const auto &entry : words) {
            const auto word = entry.toObject();
            const auto ref = AlignmentWord::reference(word.value("location"));
            if (ref.surah != chapter || ref.ayah < 1 || ref.number < 1) return false;
            if (!verses.contains(ref.ayah))
                verses.insert(ref.ayah, QuranCatalog::verseWords(chapter, ref.ayah, QuranCatalog::historicalEdition));
            if (!RecitationTimings::sameWord(word.value("word").toString(), verses.value(ref.ayah).value(ref.number - 1)))
                return false;
        }
    }
    return true;
}
}

QVariantMap RecitationTimings::qua(const QJsonObject &payload, int chapter, int first, int last,
                                  const QVariantMap &options)
{
    const auto meta = payload.value("_meta").toObject();
    QUrl url(payload.value("audio_url").toString());
    const int from = payload.value("verse_from").toInt(), to = payload.value("verse_to").toInt();
    const bool fullChapter = from == 1 && to == QuranCatalog::ayahCount(chapter);
    if (meta.value("recitation_riwayah") != "hafs" || meta.value("output_riwayah") != "hafs"
        || payload.value("chapter").toInt() != chapter || (!fullChapter && (from != first || to != last))
        || url.scheme() != "https"
        || !matchesEdition(payload.value("segments").toArray(), chapter))
        return {};
    QUrlQuery query(url);
    bool hasStart = false;
    const auto requestStart = query.queryItemValue("start_ms").toLongLong(&hasStart);
    const auto origin = AlignmentWord::microseconds(payload.value("clip_start"));
    if ((query.hasQueryItem("start_ms") && !hasStart) || requestStart < 0 || requestStart > 86400000
        || origin < 0 || qAbs(origin - requestStart * 1000) > 1000)
        return {};
    auto cues = CloudAlignment::cues(payload);
    for (auto &entry : cues) {
        auto cue = entry.toMap();
        for (auto key : {"inUs", "outUs"})
            cue[key] = cue.value(key).toLongLong() + origin;
        entry = cue;
    }
    auto selection = excerpt(cues, chapter, first, last, options);
    if (selection.isEmpty()) return {};
    const auto start = selection.value("sourceInUs").toLongLong();
    query.removeAllQueryItems("start_ms");
    query.removeAllQueryItems("end_ms");
    if (first != 1 || last != QuranCatalog::ayahCount(chapter)) {
        const qint64 endMs = selection.contains("durationUs")
            ? (start + selection.value("durationUs").toLongLong() + 999) / 1000 : 86400000;
        query.addQueryItem("start_ms", QString::number(start / 1000));
        query.addQueryItem("end_ms", QString::number(endMs));
    }
    url.setQuery(query);
    selection["url"] = url.toString();
    // The returned MP3 starts at the whole-millisecond cut requested from Preload.
    selection["sourceInUs"] = start % 1000;
    selection["timingProvider"] = QStringLiteral("QUD Technologies · Quranic Universal Audio");
    return selection;
}
