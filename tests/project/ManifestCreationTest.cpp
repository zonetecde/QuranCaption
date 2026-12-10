#include "ManifestTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void ManifestTest::createsAndReopens_data()
{
    QTest::addColumn<QString>("workflow");
    QTest::addColumn<QString>("orientation");
    QTest::addColumn<int>("width");
    QTest::addColumn<int>("height");
    QTest::newRow("recitation-portrait") << QString("recitation") << QString("portrait") << 1080 << 1920;
    QTest::newRow("caption-landscape") << QString("captionVideo") << QString("landscape") << 1920 << 1080;
    QTest::newRow("caption-square") << QString("captionVideo") << QString("square") << 1080 << 1080;
}

void ManifestTest::createsAndReopens()
{
    QFETCH(QString, workflow);
    QFETCH(QString, orientation);
    QFETCH(int, width);
    QFETCH(int, height);
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    const QString path = directory.filePath("projects");
    const QString title = QStringLiteral("R\u00e9citation \u0623\u0648\u0644\u0649");

    ProjectStore store(path);
    QVERIFY2(store.createProject(title, workflow, orientation, "toReview"),
             qPrintable(store.errorMessage()));
    const QVariantMap created = store.currentProject();
    const QString id = created.value("id").toString();
    QVERIFY(!id.isEmpty());
    QVERIFY(store.createProject(title, workflow, orientation, "toReview"));
    QCOMPARE(store.projects().size(), 2);
    QVERIFY(store.currentProject().value("id").toString() != id);
    store.closeProject();
    QVERIFY(store.currentProject().isEmpty());

    QFile file(QDir(path).filePath(id + "/project.json"));
    QVERIFY(file.open(QIODevice::ReadOnly));
    const auto manifest = QJsonDocument::fromJson(file.readAll()).object();
    QCOMPARE(manifest.value("schemaVersion").toInt(), 1);
    QCOMPARE(manifest.value("revision").toInt(-1), 0);
    QCOMPARE(manifest.value("id").toString(), id);
    QCOMPARE(manifest.value("title").toString(), title);
    QCOMPARE(manifest.value("initialWorkflow").toString(), workflow);
    QVERIFY(!manifest.contains("presetId"));
    QCOMPARE(manifest.value("projectStatus").toString(), QString("toReview"));
    const auto canvas = manifest.value("canvas").toObject();
    QCOMPARE(canvas.value("width").toInt(), width);
    QCOMPARE(canvas.value("height").toInt(), height);
    QCOMPARE(canvas.value("fpsNum").toInt(), 30);
    QCOMPARE(canvas.value("fpsDen").toInt(), 1);
    const auto tracks = manifest.value("tracks").toArray();
    QCOMPARE(tracks.size(), workflow == "recitation" ? 1 : 0);
    if (workflow == "recitation") {
        QCOMPARE(tracks.first().toObject().value("id"), manifest.value("quranTrackId"));
        QCOMPARE(tracks.first().toObject().value("kind").toString(), "subtitle");
    }
    for (const QString &field : {QString("assets"), QString("clips")}) {
        QVERIFY(manifest.value(field).isArray());
        QVERIFY(manifest.value(field).toArray().isEmpty());
    }

    ProjectStore restarted(path);
    QCOMPARE(restarted.projects().size(), 2);
    QVERIFY(restarted.currentProject().isEmpty());
    QVERIFY2(restarted.openProject(id), qPrintable(restarted.errorMessage()));
    QCOMPARE(restarted.currentProject(), created);
}

void ManifestTest::rejectsInvalidCreation()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    ProjectStore store(directory.path());
    const QDir projects(directory.path());
    QVERIFY(!store.createProject(" \t", "recitation", "portrait", "notSet"));
    QVERIFY(!store.createProject("Project", "khutba", "portrait", "notSet"));
    QVERIFY(!store.createProject("Project", "recitation", "unknown", "notSet"));
    QVERIFY(!store.createProject("Project", "recitation", "portrait", "unknown"));
    QVERIFY(projects.entryList(QDir::Dirs | QDir::NoDotAndDotDot).isEmpty());
    QVERIFY(!store.errorMessage().isEmpty());

    QVERIFY(store.createProject("Project", "recitation", "portrait", "notSet"));
    QVERIFY(store.errorMessage().isEmpty());
    const QVariantMap project = store.currentProject();
    QVERIFY(!store.openProject("../project"));
    QCOMPARE(store.currentProject(), project);
}
