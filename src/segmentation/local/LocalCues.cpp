#include "LocalCues.h"
#include "segmentation/AlignmentWord.h"
#include <QJsonArray>
#include <algorithm>

namespace {
/** Maps the upstream intro word location to its editor formula. */
QString formula(int surah, int ayah)
{
    if (surah == 1 && ayah == 1) return QStringLiteral("basmala");
    if (surah != 0) return {};
    if (ayah == 1) return QStringLiteral("istiadha");
    if (ayah == 2) return QStringLiteral("takbir");
    if (ayah == 3) return QStringLiteral("tahmeed");
    return {};
}

/** Splits each upstream segment at repetitions and omissions, preserving its actual word range. */
void appendWords(const QJsonArray &words, int surah, int ayah, bool intro, QVariantList &cues)
{
    QVariantMap cue;
    QVariantList timings;
    int previous = 0, scoredWords = 0;
    double scoreSum = 0;
    /** Uses QRTT's mean word score rounded to three decimal places. */
    const auto finishRange = [&] {
        if (timings.isEmpty()) return;
        if (scoredWords) cue.insert("confidence", qRound64(1000 * scoreSum / scoredWords) / 1000.0);
        cue.insert("words", timings);
        cues.append(cue);
        timings.clear();
        scoredWords = 0;
        scoreSum = 0;
    };
    for (const auto &value : words) {
        const auto word = value.toObject();
        const auto ref = AlignmentWord::reference(word.value("location"));
        const auto start = AlignmentWord::microseconds(word.value("start"));
        const auto end = AlignmentWord::microseconds(word.value("end"));
        const QString phrase = intro ? formula(ref.surah, ref.ayah) : QString{};
        if (!ref.number || start < 0 || end <= start
            || (intro ? phrase.isEmpty() : (ref.surah != surah || ref.ayah != ayah)))
            continue;
        if (cue.isEmpty() || ref.number != previous + 1 || cue.value("formulaId").toString() != phrase) {
            finishRange();
            cue = {{"inUs", start}};
            if (intro) cue.insert("formulaId", phrase);
            else {
                cue.insert("surah", surah);
                cue.insert("ayah", ayah);
                cue.insert("firstWord", ref.number - 1);
            }
        }
        const auto offset = cue.value("inUs").toLongLong();
        timings.append(AlignmentWord::timing(ref.number, start - offset, end - offset));
        const double score = word.value("score").toDouble(-1);
        if (score >= 0 && score <= 1) {
            scoreSum += score;
            ++scoredWords;
        }
        cue.insert("outUs", end);
        if (!intro) cue.insert("lastWord", ref.number - 1);
        previous = ref.number;
    }
    finishRange();
}
}

QVariantList LocalCues::fromOutput(const QJsonObject &output)
{
    QVariantList cues;
    for (const auto &entry : output.value("surahs").toArray()) {
        const auto block = entry.toObject();
        const int surah = block.value("surah").toInt();
        appendWords(block.value("intro").toObject().value("words").toArray(), 0, 0, true, cues);
        for (const auto &entryAyah : block.value("ayahs").toArray()) {
            const auto ayah = entryAyah.toObject();
            for (const auto &segment : ayah.value("segments").toArray())
                appendWords(segment.toObject().value("words").toArray(), surah, ayah.value("ayah").toInt(), false, cues);
        }
    }
    std::stable_sort(cues.begin(), cues.end(), [](const QVariant &left, const QVariant &right) {
        return left.toMap().value("inUs").toLongLong() < right.toMap().value("inUs").toLongLong();
    });
    return cues;
}
