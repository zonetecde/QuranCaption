#include "QuranCatalog.h"

#include <QFile>
#include <QHash>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QMutex>
#include <QStringList>

namespace QuranCatalog {

const QString reading = QStringLiteral("hafs");
const QString edition = QStringLiteral("tanzil-simple-minimal-1.1");
const QString historicalEdition = QStringLiteral("quran-caption-main-fbc2e77");

namespace {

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

QVariantList wordAnnotations(int surah, int ayah, qsizetype wordCount)
{
    QVariantList annotations;
    const auto units = historicalChapter(surah).value(QString::number(ayah)).toObject().value("w").toArray();
    if (units.size() != wordCount)
        return {};
    annotations.reserve(units.size());
    for (const auto &unit : units) {
        const auto word = unit.toObject();
        annotations.append(QVariantMap{{"translation", word.value("e").toString()},
                                       {"transliteration", word.value("d").toString()}});
    }
    return annotations;
}

QVariantList chapters()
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

int ayahCount(int surah)
{
    return catalog().ayahCounts.value(surah);
}

QString formulaText(const QString &id)
{
    return formulaCatalog().value(id).toString();
}

}
