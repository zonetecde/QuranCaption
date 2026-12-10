#include "segmentation/local/LocalCues.h"
#include <QJsonDocument>
#include <QtTest>

class LocalCuesTest : public QObject
{
    Q_OBJECT
private slots:
    /** Preserves silence, repeated words, omitted words and formula identities in chronological order. */
    void mapsCanonicalSegments()
    {
        const auto output = QJsonDocument::fromJson(R"({"surahs":[{"surah":2,"intro":{"words":[
            {"location":"0:1:1","start":0.1,"end":0.3},{"location":"0:1:2","start":0.3,"end":0.5},
            {"location":"1:1:1","start":0.7,"end":0.9}]},"ayahs":[{"ayah":3,"segments":[{"words":[
            {"location":"2:3:2","start":1,"end":1.4,"score":0.4,"word":"untrusted"},
            {"location":"2:3:3","start":1.5,"end":2,"score":0.8},
            {"location":"2:3:3","start":2.5,"end":3,"score":0.97},
            {"location":"2:3:5","start":4,"end":5}]}]}]}]})");
        const auto cues = LocalCues::fromOutput(output.object());
        QCOMPARE(cues.size(), 5);
        QCOMPARE(cues[0].toMap().value("formulaId"), QStringLiteral("istiadha"));
        QCOMPARE(cues[0].toMap().value("outUs").toLongLong(), 500000);
        QCOMPARE(cues[1].toMap().value("formulaId"), QStringLiteral("basmala"));
        QCOMPARE(cues[0].toMap().value("words").toList().size(), 2);
        const QVariantList words{QVariantMap{{"word",2},{"startUs",0LL},{"endUs",400000LL}},
                                 QVariantMap{{"word",3},{"startUs",500000LL},{"endUs",1000000LL}}};
        QCOMPARE(cues[2].toMap(), (QVariantMap{{"surah",2},{"ayah",3},{"firstWord",1},{"lastWord",2},
                  {"inUs",1000000LL},{"outUs",2000000LL},{"words",words},{"confidence",0.6}}));
        QCOMPARE(cues[3].toMap().value("firstWord").toInt(), 2);
        QCOMPARE(cues[3].toMap().value("confidence").toDouble(), 0.97);
        QCOMPARE(cues[3].toMap().value("words").toList(),
                 (QVariantList{QVariantMap{{"word",3},{"startUs",0LL},{"endUs",500000LL}}}));
        QCOMPARE(cues[4].toMap().value("firstWord").toInt(), 4);
        QVERIFY(!cues[4].toMap().contains("confidence"));
    }
};
QTEST_APPLESS_MAIN(LocalCuesTest)
#include "local_cues_test.moc"
