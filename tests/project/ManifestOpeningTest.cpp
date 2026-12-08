#include "ManifestTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void ManifestTest::opensOriginalMinimalManifest()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(minimalManifest()).toJson()).isEmpty());

    ProjectStore store(directory.path());
    QCOMPARE(store.projects().size(), 1);
    QVERIFY2(store.openProject(fixtureId), qPrintable(store.errorMessage()));
    const QVariantMap project = store.currentProject();
    QVERIFY(!project.contains("presetId"));
    QCOMPARE(project.value("projectStatus").toString(), QString("notSet"));
    QCOMPARE(project.value("canvas").toMap().value("width").toInt(), 720);
}

void ManifestTest::opensImportedMedia()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());

    ProjectStore store(directory.path());
    QVERIFY2(store.openProject(fixtureId), qPrintable(store.errorMessage()));
    QCOMPARE(store.currentProject().value("assets").toList().size(), 1);
    QVERIFY(store.currentProject().value("clips").toList().isEmpty());
}

void ManifestTest::ignoresLegacyProjectPreset()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    auto legacy = minimalManifest();
    legacy["presetId"] = "khutba";
    legacy["projectStatus"] = "toReview";
    const QByteArray contents = QJsonDocument(legacy).toJson();
    const QString path = writeManifest(directory, contents);
    QVERIFY(!path.isEmpty());

    ProjectStore store(directory.path());
    QCOMPARE(store.projects().size(), 1);
    QVERIFY(store.openProject(fixtureId));
    const QVariantMap project = store.currentProject();
    QVERIFY(!project.contains("presetId"));
    QCOMPARE(project.value("initialWorkflow").toString(), QString("captionVideo"));
    QCOMPARE(project.value("projectStatus").toString(), QString("toReview"));
    QCOMPARE(project.value("canvas").toMap().value("width").toInt(), 720);
    QFile file(path);
    QVERIFY(file.open(QIODevice::ReadOnly));
    QCOMPARE(file.readAll(), contents);
}
