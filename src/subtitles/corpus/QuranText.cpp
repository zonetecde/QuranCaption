#include "QuranText.h"
#include "QuranCatalog.h"

#include <QCoreApplication>

using QuranCatalog::edition;
using QuranCatalog::historicalEdition;
using QuranCatalog::reading;
using QuranCatalog::verseWords;

QVariantMap QuranText::verseInfo(int surah, int ayah)
{
    if (surah < 1 || surah > 114 || ayah < 1)
        return {};
    const auto words = verseWords(surah, ayah, edition);
    return {{"text", words.join(' ')}, {"wordCount", words.size()},
            {"ayahCount", QuranCatalog::ayahCount(surah)},
            {"reading", reading}, {"corpusVersion", edition}};
}

QVariantList QuranText::chapters()
{
    return QuranCatalog::chapters();
}

QVariantMap QuranText::pickerVerse(int surah, int ayah, const QString &corpusVersion)
{
    const QString &selectedEdition = corpusVersion.isEmpty() ? historicalEdition : corpusVersion;
    const auto words = verseWords(surah, ayah, selectedEdition);
    if (words.isEmpty())
        return {};
    const auto chapter = chapters().value(surah - 1).toMap();
    return {{"text", words.join(' ')}, {"words", words}, {"wordCount", words.size()},
            {"ayahCount", chapter.value("ayahCount")},
            {"reading", reading}, {"corpusVersion", selectedEdition}};
}

QVariantList QuranText::formulas()
{
    return {QVariantMap{{"id", "silence"}, {"name", qtTrId("editor.subtitle.formula.silence")}},
            QVariantMap{{"id", "basmala"}, {"name", qtTrId("editor.subtitle.formula.basmala")}},
            QVariantMap{{"id", "istiadha"}, {"name", qtTrId("editor.subtitle.formula.istiadha")}},
            QVariantMap{{"id", "amin"}, {"name", qtTrId("editor.subtitle.formula.amin")}},
            QVariantMap{{"id", "takbir"}, {"name", qtTrId("editor.subtitle.formula.takbir")}},
            QVariantMap{{"id", "tahmeed"}, {"name", qtTrId("editor.subtitle.formula.tahmeed")}},
            QVariantMap{{"id", "tasleem"}, {"name", qtTrId("editor.subtitle.formula.tasleem")}},
            QVariantMap{{"id", "sadaqa"}, {"name", qtTrId("editor.subtitle.formula.sadaqa")}}};
}

bool QuranText::isSilence(const QVariantMap &content)
{
    return content.value("kind").toString() == "presetFormula"
        && content.value("formulaId").toString() == "silence" && content.value("formulaVersion").toLongLong() == 1;
}

QString QuranText::resolve(const QVariantMap &content)
{
    const QString kind = content.value("kind").toString();
    if (kind == "freeText")
        return content.value("text").toString();
    if (kind == "structuredTranscript") {
        QString transcript;
        for (const QVariant &entry : content.value("blocks").toList()) {
            const auto block = entry.toMap();
            const QString blockKind = block.value("kind").toString();
            QString text = blockKind == "quranFragment" ? resolve(block) : block.value("text").toString();
            if (text.trimmed().isEmpty() || (blockKind != "freeText" && blockKind != "quotation" && blockKind != "quranFragment"))
                return {};
            if (blockKind == "quotation")
                text = QChar(0x201c) + text.trimmed() + QChar(0x201d);
            if (!transcript.isEmpty() && !transcript.back().isSpace() && !text.front().isSpace()
                && !(blockKind == "freeText" && text.front().isPunct()))
                transcript += ' ';
            transcript += text;
        }
        return transcript.trimmed();
    }
    if (kind == "presetFormula") {
        return content.value("formulaVersion").toLongLong() == 1
            ? QuranCatalog::formulaText(content.value("formulaId").toString()) : QString{};
    }
    if (kind != "quranFragment" || content.value("reading").toString() != reading)
        return {};

    const auto words = verseWords(content.value("surah").toInt(), content.value("ayah").toInt(),
                                 content.value("corpusVersion").toString());
    const qint64 first = content.value("firstWord", -1).toLongLong();
    const qint64 last = content.value("lastWord", -1).toLongLong();
    if (first < 0 || last < first || last >= words.size())
        return {};
    return words.sliced(first, last - first + 1).join(' ');
}

QString QuranText::clipText(const QVariantMap &clip)
{
    const QString original = resolve(clip.value("content").toMap());
    if (original.isEmpty())
        return {};
    QStringList lines{original};
    for (const QVariant &entry : clip.value("translations").toList()) {
        const auto translation = entry.toMap();
        const QString text = translation.value("text").toString();
        if (translation.value("kind").toString() == "freeText" && !text.isEmpty())
            lines.append(text);
    }
    return lines.join('\n');
}
