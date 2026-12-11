#include "RecitationTimings.h"
#include "segmentation/AlignmentWord.h"
#include "subtitles/corpus/QuranCatalog.h"
#include <QJsonArray>

namespace {
/** Retains Arabic letters, folding the vocalized alif and omitting elongation marks. */
QString letters(const QString &word)
{
    QString result;
    for (QChar ch : word.normalized(QString::NormalizationForm_D)) {
        if (ch.isLetter() && ch != QChar(0x0640) && ch != QChar(0x06e5) && ch != QChar(0x06e6))
            result += ch == QChar(0x0671) ? QChar(0x0627) : ch;
    }
    return result;
}

/** Checks each one-based word against its corresponding historical Hafs corpus entry. */
QHash<int, int> verifiedVerses(const QJsonObject &data, int chapter)
{
    QHash<int, int> counts;
    if (data.value("surah").toInt() != chapter || data.value("edition") != "hafs" || data.value("counting") != "kufi")
        return {};
    for (const auto &entry : data.value("ayahs").toArray()) {
        const auto row = entry.toArray();
        const int ayah = row.at(0).toInt();
        const auto words = row.at(1).toArray();
        const auto local = QuranCatalog::verseWords(chapter, ayah, QuranCatalog::historicalEdition);
        if (words.isEmpty() || words.size() != local.size() || counts.contains(ayah))
            return {};
        for (int i = 0; i < words.size(); ++i) {
            const auto word = words.at(i).toArray();
            if (word.at(0).toInt() != i + 1 || !RecitationTimings::sameWord(word.at(1).toString(), local.at(i)))
                return {};
        }
        counts.insert(ayah, words.size());
    }
    return counts;
}
}

bool RecitationTimings::sameWord(const QString &left, const QString &right)
{
    const auto base = letters(left);
    return !base.isEmpty() && base == letters(right);
}

QVariantList RecitationTimings::listen(const QJsonObject &timing, const QJsonObject &text, int chapter)
{
    if (timing.value("surah").toInt() != chapter)
        return {};
    const auto verses = verifiedVerses(text.value("data").toObject(), chapter);
    QVariantList cues, words;
    QVariantMap cue;
    int previousAyah = 0, previousWord = 0, previousOccurrence = 0;
    qint64 previousEnd = 0;
    for (const auto &entry : timing.value("words").toArray()) {
        const auto row = entry.toArray();
        const int ayah = row.at(0).toInt(), word = row.at(1).toInt(), occurrence = row.at(4).toInt();
        const qint64 start = row.at(2).toInt(-1) * 1000LL, end = row.at(3).toInt(-1) * 1000LL;
        if (word < 1 || word > verses.value(ayah) || start < previousEnd || end <= start || occurrence < 1)
            return {};
        if (ayah != previousAyah || word != previousWord + 1 || occurrence != previousOccurrence) {
            if (!cue.isEmpty()) {
                cue["words"] = words;
                cues.append(cue);
                words.clear();
            }
            cue = {{"surah", chapter}, {"ayah", ayah}, {"firstWord", word - 1}, {"inUs", start}};
        }
        const qint64 offset = cue.value("inUs").toLongLong();
        words.append(AlignmentWord::timing(word, start - offset, end - offset));
        cue["lastWord"] = word - 1;
        cue["outUs"] = end;
        previousAyah = ayah;
        previousWord = word;
        previousOccurrence = occurrence;
        previousEnd = end;
    }
    if (!cue.isEmpty()) {
        cue["words"] = words;
        cues.append(cue);
    }
    return cues;
}
