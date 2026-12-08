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
