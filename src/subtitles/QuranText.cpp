#include "QuranText.h"

#include <QCoreApplication>
#include <QFile>
#include <QHash>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QMutex>
#include <QStringList>

namespace {

const QString reading = QStringLiteral("hafs");
const QString edition = QStringLiteral("tanzil-simple-minimal-1.1");
const QString historicalEdition = QStringLiteral("quran-caption-main-fbc2e77");

struct Catalog {
    QJsonObject verses;
    QHash<int, int> ayahCounts;
};

/** Reads the embedded JSON without altering its Unicode text. */
QJsonDocument resource(const QString &path)
{
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly))
        return {};
    return QJsonDocument::fromJson(file.readAll());
}

/** Loads the corpus only when the editor first needs Quran text. */
const Catalog &catalog()
{
    /** Indexes chapter lengths once from the source keys. */
    static const Catalog contents = [] {
        Catalog result;
        result.verses = resource(QStringLiteral(":/QuranCaption/assets/tanzil-simple-minimal-1.1.json"))
                            .object().value("verses").toObject();
        for (auto it = result.verses.constBegin(); it != result.verses.constEnd(); ++it) {
            const QString key = it.key();
            const qsizetype delimiter = key.indexOf(':');
            const int surah = key.left(delimiter).toInt();
            const int ayah = key.mid(delimiter + 1).toInt();
            int &count = result.ayahCounts[surah];
            count = qMax(count, ayah);
        }
        return result;
    }();
    return contents;
}

/** Loads the independent formula catalog without reading the Quran edition. */
const QJsonObject &formulaCatalog()
{
    static const auto formulas = resource(QStringLiteral(":/QuranCaption/assets/subtitle-formulas-v1.json")).object();
    return formulas;
}

/** Loads each historical chapter on demand, including for export worker threads. */
QJsonObject historicalChapter(int surah)
{
    static QMutex mutex;
    static QHash<int, QJsonObject> cache;
    const QMutexLocker lock(&mutex);
    if (!cache.contains(surah)) {
        const auto path = QStringLiteral(":/QuranCaption/assets/quran/%1.json").arg(surah);
        cache.insert(surah, resource(path).object());
    }
    return cache.value(surah);
}

/** Looks up word units in the edition recorded by the subtitle. */
QStringList verseWords(int surah, int ayah, const QString &corpusVersion)
{
    if (surah < 1 || surah > 114 || ayah < 1)
        return {};
    QStringList words;
    if (corpusVersion == edition) {
        const auto key = QString::number(surah) + ':' + QString::number(ayah);
        const auto units = catalog().verses.value(key).toArray();
        for (const auto &unit : units)
            words.append(unit.toString());
    } else if (corpusVersion == historicalEdition) {
        const auto verse = historicalChapter(surah).value(QString::number(ayah)).toObject();
        const auto units = verse.value("w").toArray();
        for (const auto &unit : units)
            words.append(unit.toObject().value("c").toString());
    }
    return words;
}

}

QVariantMap QuranText::verseInfo(int surah, int ayah)
{
    if (surah < 1 || surah > 114 || ayah < 1)
        return {};
    const auto words = verseWords(surah, ayah, edition);
    return {{"text", words.join(' ')}, {"wordCount", words.size()},
            {"ayahCount", catalog().ayahCounts.value(surah)},
            {"reading", reading}, {"corpusVersion", edition}};
}

QVariantList QuranText::chapters()
{
    /** Maps the original chapter metadata to the fields consumed by the editor. */
    static const QVariantList result = [] {
        const auto metadata = resource(QStringLiteral(":/QuranCaption/assets/quran/surahs.json")).array();
        QVariantList rows;
        rows.reserve(metadata.size());
        for (const auto &entry : metadata) {
            const auto chapter = entry.toObject();
            rows.append(QVariantMap{{"id", chapter.value("id").toInt()},
                                    {"name", chapter.value("name").toString()},
                                    {"arabicName", chapter.value("arabic").toString()},
                                    {"ayahCount", chapter.value("totalAyah").toInt()}});
        }
        return rows;
    }();
    return result;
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
            ? formulaCatalog().value(content.value("formulaId").toString()).toString() : QString{};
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
