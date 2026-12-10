#include "ManifestTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void ManifestTest::rejectsInvalidManifests_data()
{
    QTest::addColumn<QByteArray>("contents");
    QTest::newRow("corrupt-json") << QByteArray("{");
    auto fixture = minimalManifest();
    fixture["schemaVersion"] = 2;
    QTest::newRow("unknown-version") << QJsonDocument(fixture).toJson();
    fixture["schemaVersion"] = 1;
    fixture["tracks"] = QJsonArray{QJsonObject{{"kind", "audio"}}};
    QTest::newRow("unsupported-track-data") << QJsonDocument(fixture).toJson();
    fixture["tracks"] = QJsonArray{};
    auto escaping = mediaManifest();
    auto asset = escaping.value("assets").toArray().first().toObject();
    asset["path"] = "assets/../../other.mp4";
    escaping["assets"] = QJsonArray{asset};
    QTest::newRow("media-outside-project") << QJsonDocument(escaping).toJson();
    auto recitationProject = minimalManifest();
    recitationProject["initialWorkflow"] = "recitation";
    QTest::newRow("missing-quran-track") << QJsonDocument(recitationProject).toJson();
    const QString other = "00000000-0000-4000-8000-000000000202";
    recitationProject["quranTrackId"] = assetId;
    recitationProject["tracks"] = QJsonArray{QJsonObject{{"id", assetId}, {"kind", "subtitle"}},
                                              QJsonObject{{"id", other}, {"kind", "subtitle"}}};
    const QJsonObject verse{{"kind", "quranFragment"}, {"reading", "hafs"}, {"corpusVersion", "test"},
                            {"surah", 1}, {"ayah", 1}, {"firstWord", 0}, {"lastWord", 1}};
    QJsonObject cue{{"id", "00000000-0000-4000-8000-000000000203"}, {"trackId", other},
                    {"inUs", 0}, {"outUs", 1000000}, {"content", verse}};
    recitationProject["clips"] = QJsonArray{cue};
    QTest::newRow("verse-on-auxiliary-track") << QJsonDocument(recitationProject).toJson();
    cue["content"] = QJsonObject{{"kind", "structuredTranscript"}, {"blocks", QJsonArray{verse}}};
    recitationProject["clips"] = QJsonArray{cue};
    QTest::newRow("embedded-verse-on-auxiliary-track") << QJsonDocument(recitationProject).toJson();
    fixture["id"] = "00000000-0000-4000-8000-000000000201";
    QTest::newRow("uuid-does-not-match-directory") << QJsonDocument(fixture).toJson();
    fixture["id"] = fixtureId;
    fixture["canvas"] = QJsonObject{{"width", 720.5}, {"height", 1280}, {"fpsNum", 30}, {"fpsDen", 1}};
    QTest::newRow("fractional-canvas-width") << QJsonDocument(fixture).toJson();
}

void ManifestTest::rejectsInvalidManifests()
{
    QFETCH(QByteArray, contents);
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    const QString path = writeManifest(directory, contents);
    QVERIFY(!path.isEmpty());

    ProjectStore store(directory.path());
    QVERIFY(store.projects().isEmpty());
    QVERIFY(!store.openProject(fixtureId));
    QVERIFY(!store.errorMessage().isEmpty());
    QVERIFY(store.currentProject().isEmpty());
    QFile file(path);
    QVERIFY(file.open(QIODevice::ReadOnly));
    QCOMPARE(file.readAll(), contents);
}
