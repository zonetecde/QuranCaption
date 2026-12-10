#include "segmentation/cloud/CloudAlignment.h"

#include <QJsonDocument>
#include <QJsonObject>
#include <QObject>
#include <QTest>

class CloudAlignmentTest : public QObject
{
    Q_OBJECT

private slots:
    /** Keeps verse boundaries and repeated words at their observed relative times. */
    void splitsTimedReferences();
    /** Accepts a single-verse range without word timing and rejects a corrupt result atomically. */
    void validatesUntimedRanges();
};

void CloudAlignmentTest::splitsTimedReferences()
{
    const auto result = QJsonDocument::fromJson(R"({"segments":[
        {"time_from":5,"time_to":11,"ref_from":"1:1:3","ref_to":"1:2:1",
         "confidence":0.75,"has_missing_words":true,"matched_text":"untrusted","words":[
            {"location":"1:1:3","start":0.2,"end":1},
            {"location":"1:1:4","start":1,"end":2},
            {"location":"1:1:4","start":2.5,"end":4},
            {"location":"1:2:1","start":4.1,"end":5.9}]},
        {"time_from":12,"time_to":13,"special_type":"Isti'adha","words":[
            {"location":"0:0:1","start":0.15,"end":0.35}]}]})").object();
    const auto cues = CloudAlignment::cues(result);
    QCOMPARE(cues.size(), 4);
    QCOMPARE(cues[0].toMap().value("firstWord").toInt(), 2);
    QCOMPARE(cues[0].toMap().value("lastWord").toInt(), 3);
    QCOMPARE(cues[0].toMap().value("inUs").toLongLong(), 5000000);
    QCOMPARE(cues[0].toMap().value("outUs").toLongLong(), 7000000);
    QCOMPARE(cues[1].toMap().value("inUs").toLongLong(), 7500000);
    QCOMPARE(cues[2].toMap().value("ayah").toInt(), 2);
    QCOMPARE(cues[2].toMap().value("outUs").toLongLong(), 11000000);
    QCOMPARE(cues[3].toMap().value("formulaId").toString(), "istiadha");
    const auto first = cues[0].toMap();
    const auto words = first.value("words").toList();
    QCOMPARE(words.size(), 2);
    QCOMPARE(words.first().toMap(), (QVariantMap{{"word",3},{"startUs",200000LL},{"endUs",1000000LL}}));
    QCOMPARE(words.last().toMap(), (QVariantMap{{"word",4},{"startUs",1000000LL},{"endUs",2000000LL}}));
    QCOMPARE(cues[1].toMap().value("words").toList(),
             (QVariantList{QVariantMap{{"word",4},{"startUs",0LL},{"endUs",1500000LL}}}));
    QCOMPARE(cues[2].toMap().value("words").toList(),
             (QVariantList{QVariantMap{{"word",1},{"startUs",0LL},{"endUs",1800000LL}}}));
    QCOMPARE(cues[3].toMap().value("words").toList(),
             (QVariantList{QVariantMap{{"word",1},{"startUs",150000LL},{"endUs",350000LL}}}));
    QCOMPARE(first.value("confidence").toDouble(), 0.75);
    QVERIFY(cues[2].toMap().value("coverageWarning").toBool());
    QVERIFY(!first.contains("matched_text"));
}

void CloudAlignmentTest::validatesUntimedRanges()
{
    auto result = QJsonDocument::fromJson(R"({"segments":[
        {"time_from":1,"time_to":2,"ref_from":"4:94:1","ref_to":"4:94:3",
         "potentially_undersegmented":true}]})").object();
    const auto cues = CloudAlignment::cues(result);
    QCOMPARE(cues.size(), 1);
    QCOMPARE(cues.first().toMap().value("lastWord").toInt(), 2);
    QVERIFY(cues.first().toMap().value("words").toList().isEmpty());
    QVERIFY(!cues.first().toMap().contains("confidence"));
    QVERIFY(cues.first().toMap().value("coverageWarning").toBool());
    result = QJsonDocument::fromJson(R"({"segments":[
        {"time_from":1,"time_to":2,"ref_from":"4:94:1","ref_to":"4:94:3"},
        {"time_from":3,"time_to":4,"ref_from":"4:95:1","ref_to":"4:96:4"}]})").object();
    QVERIFY(CloudAlignment::cues(result).isEmpty());
}

QTEST_APPLESS_MAIN(CloudAlignmentTest)
#include "CloudAlignmentTest.moc"
