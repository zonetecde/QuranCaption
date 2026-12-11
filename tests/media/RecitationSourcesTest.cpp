#include "media/sources/recitations/RecitationTimings.h"
#include "subtitles/corpus/QuranCatalog.h"
#include <QJsonArray>
#include <QTest>
#include <QUrlQuery>

namespace {
/** Builds a Listen2Quran edition response from the pinned offline word identities. */
QJsonObject referenceText()
{
    QJsonArray rows;
    for (int ayah = 1; ayah <= 2; ++ayah) {
        QJsonArray words;
        for (const auto &word : QuranCatalog::verseWords(1, ayah, QuranCatalog::historicalEdition))
            words.append(QJsonArray{words.size() + 1, word});
        rows.append(QJsonArray{ayah, words});
    }
    return {{"data", QJsonObject{{"edition", "hafs"}, {"counting", "kufi"}, {"surah", 1}, {"ayahs", rows}}}};
}

/** Builds one QUA segment with segment-relative word intervals for consecutive verses. */
QJsonObject preload()
{
    QJsonArray words;
    for (int ayah = 1; ayah <= 2; ++ayah)
        words.append(QJsonObject{{"word", QuranCatalog::verseWords(1, ayah, QuranCatalog::historicalEdition).value(0)},
            {"location", QStringLiteral("1:%1:1").arg(ayah)}, {"start", ayah - 1}, {"end", ayah - 0.1}});
    return {{"_meta", QJsonObject{{"recitation_riwayah", "hafs"}, {"output_riwayah", "hafs"}}},
        {"chapter", 1}, {"verse_from", 1}, {"verse_to", 1}, {"clip_start", 40.0},
        {"audio_url", "https://audio.example/1.mp3?start_ms=40000&end_ms=43000"},
        {"segments", QJsonArray{QJsonObject{{"kind", "quran"}, {"time_from", 0.5}, {"time_to", 2.5}, {"words", words}}}}};
}
}

class RecitationSourcesTest final : public QObject
{
    Q_OBJECT
private slots:
    /** Repeated words start another fragment and all word intervals remain cue-local. */
    void listenRepetitions()
    {
        const QJsonObject timing{{"surah", 1}, {"words", QJsonArray{
            QJsonArray{2, 1, 42000, 42500, 1}, QJsonArray{2, 2, 42500, 43000, 1},
            QJsonArray{2, 1, 44000, 44500, 2}}}};
        const auto cues = RecitationTimings::listen(timing, referenceText(), 1);
        QCOMPARE(cues.size(), 2);
        const auto source = RecitationTimings::excerpt(cues, 1, 2, 2, {{"startEarlierMs", 0}, {"endLaterMs", 0}});
        QCOMPARE(source.value("sourceInUs").toLongLong(), 42000000);
        QCOMPARE(source.value("durationUs").toLongLong(), 2500000);
        const auto placed = source.value("cues").toList();
        QCOMPARE(placed.first().toMap().value("inUs").toLongLong(), 0);
        QCOMPARE(placed.last().toMap().value("inUs").toLongLong(), 2000000);
        QCOMPARE(placed.last().toMap().value("words").toList().first().toMap().value("startUs").toLongLong(), 0);
    }
    /** An incompatible text identity or numbering system disallows subtitle placement. */
    void mismatchedEdition()
    {
        const QJsonObject timing{{"surah", 1}, {"words", QJsonArray{QJsonArray{1, 1, 100, 200, 1}}}};
        const auto badText = QJsonObject{{"data", QJsonObject{{"edition", "hafs"}, {"counting", "kufi"}, {"surah", 1},
            {"ayahs", QJsonArray{QJsonArray{1, QJsonArray{QJsonArray{1, "wrong"}}}}}}}};
        QVERIFY(RecitationTimings::listen(timing, badText, 1).isEmpty());
        auto other = referenceText().value("data").toObject();
        other["counting"] = "madani";
        QVERIFY(RecitationTimings::listen(timing, {{"data", other}}, 1).isEmpty());
    }
    /** The requested first verse keeps the chapter opening while excluding the rest of a QUA segment. */
    void quaOpeningAndRange()
    {
        const auto source = RecitationTimings::qua(preload(), 1, 1, 1, {{"startEarlierMs", 0}, {"endLaterMs", 0}});
        const auto cues = source.value("cues").toList();
        QCOMPARE(cues.size(), 1);
        QCOMPARE(cues.first().toMap().value("inUs").toLongLong(), 40500000);
        QCOMPARE(cues.first().toMap().value("outUs").toLongLong(), 41400000);
        const QUrlQuery query(QUrl(source.value("url").toString()));
        QCOMPARE(query.queryItemValue("end_ms"), "41400");
        QCOMPARE(source.value("sourceInUs").toLongLong(), 0);
    }
    /** A cut QUA file starts on its own timeline while an entire chapter retains original timing. */
    void quaCutAndFullChapter()
    {
        auto payload = preload();
        payload["verse_from"] = 2;
        payload["verse_to"] = 2;
        const auto cut = RecitationTimings::qua(payload, 1, 2, 2, {{"startEarlierMs", 0}, {"endLaterMs", 0}});
        QCOMPARE(cut.value("cues").toList().size(), 1);
        QCOMPARE(cut.value("cues").toList().first().toMap().value("inUs").toLongLong(), 0);
        QCOMPARE(QUrlQuery(QUrl(cut.value("url").toString())).queryItemValue("start_ms"), "41500");
        payload["verse_from"] = 1;
        payload["verse_to"] = 7;
        const auto full = RecitationTimings::qua(payload, 1, 1, 7, {});
        QCOMPARE(full.value("url").toString(), "https://audio.example/1.mp3");
        QVERIFY(!full.contains("durationUs"));
        QCOMPARE(RecitationTimings::qua(payload, 1, 2, 2, {{"startEarlierMs", 0}, {"endLaterMs", 0}}), cut);
        payload["segments"] = QJsonArray{};
        QVERIFY(RecitationTimings::qua(payload, 1, 1, 7, {}).isEmpty());
    }
};
QTEST_GUILESS_MAIN(RecitationSourcesTest)
#include "RecitationSourcesTest.moc"
