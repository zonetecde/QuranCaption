#include "ProjectStoreTest.h"
#include "app/UserSettings.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void ProjectStoreTest::excludesSegmentationModeFromUserPreferences()
{
    QTemporaryDir directory;
    QFile file(directory.filePath("preferences.json"));
    QVERIFY(file.open(QIODevice::WriteOnly));
    const QByteArray prefs = R"({"huggingFaceToken":"fixture","subtitleEditor":{"rate":1.5,"segmentationMode":"manual"}})";
    QCOMPARE(file.write(prefs), prefs.size());
    file.close();
    UserSettings settings(file.fileName());
    QVERIFY(!settings.setReadingOption("segmentationMode", "manual"));
    QCOMPARE(settings.readingOptions(), QVariantMap({{"rate", 1.5}}));
    QVERIFY(file.open(QIODevice::ReadOnly));
    const auto saved = QJsonDocument::fromJson(file.readAll()).object();
    QCOMPARE(saved.value("huggingFaceToken").toString(), "fixture");
    QCOMPARE(saved.value("subtitleEditor").toObject().toVariantMap(), settings.readingOptions());
}

void ProjectStoreTest::savesAndReopensFreeTextSubtitle()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto initial = store.currentProject();
    const QString first = QStringLiteral("Bonjor \u0627\u0644\u0633\u0644\u0627\u0645");
    const QString corrected = QStringLiteral("Bonjour \u0627\u0644\u0633\u0644\u0627\u0645");
    const QString id = saveSubtitle(store, {}, first, 1000000, 6000000);
    QVERIFY2(!id.isEmpty(), qPrintable(store.errorMessage()));
    const auto created = store.currentProject();
    const auto track = created.value("tracks").toList().last().toMap();
    const auto clip = created.value("clips").toList().last().toMap();
    QCOMPARE(track.value("kind").toString(), QStringLiteral("subtitle"));
    QCOMPARE(clip.value("trackId"), track.value("id"));
    QCOMPARE(clip.value("id").toString(), id);
    QCOMPARE(clip.value("inUs").toLongLong(), 1000000);
    QCOMPARE(clip.value("outUs").toLongLong(), 6000000);
    QVERIFY(!clip.contains("assetId") && !clip.contains("sourceInUs"));
    const QVariantMap expected{{"kind", "freeText"}, {"text", first}, {"language", "und"}};
    QCOMPARE(clip.value("content").toMap(), expected);
    QCOMPARE(created.value("avLinks"), initial.value("avLinks"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QVERIFY(store.redo());
    QCOMPARE(saveSubtitle(store, id, corrected, 1000000, 6000000), id);
    const auto revised = store.currentProject();
    QCOMPARE(saveSubtitle(store, id, corrected, 1000000, 6000000), id);
    QCOMPARE(store.currentProject().value("revision"), revised.value("revision"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), created.value("clips"));
    QVERIFY(store.redo());

    ProjectStore reopened(directory.path());
    QVERIFY(reopened.openProject(fixtureId));
    const auto reopenedClips = reopened.currentProject().value("clips").toList();
    QCOMPARE(reopenedClips.last().toMap().value("content").toMap().value("text").toString(), corrected);
    QCOMPARE(reopenedClips.last().toMap().value("id").toString(), id);
    QVERIFY(reopened.removeTrack(track.value("id").toString()));
    QCOMPARE(reopened.currentProject().value("clips"), initial.value("clips"));
    QVERIFY(reopened.undo());
    QCOMPARE(reopened.currentProject().value("clips").toList(), reopenedClips);
}

void ProjectStoreTest::reportsRepeatedProjectErrors()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    ProjectStore store(directory.path());
    QSignalSpy failure(&store, &ProjectStore::errorMessageChanged);
    QVERIFY(!store.openProject(fixtureId));
    const QString message = store.errorMessage();
    QVERIFY(!message.isEmpty());
    QVERIFY(!store.openProject(fixtureId));
    QCOMPARE(store.errorMessage(), message);
    QCOMPARE(failure.size(), 2);
}

void ProjectStoreTest::segmentationTabKeepsEditorSnapshot()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("First", "recitation", "portrait", "notSet"));
    const auto firstId = store.currentProject().value("id").toString();
    QSignalSpy current(&store, &ProjectStore::currentProjectChanged);
    QSignalSpy editor(&store, &ProjectStore::projectContentChanged);
    QVERIFY(store.setSegmentationMode("manual"));
    QCOMPARE(store.segmentationMode(), QStringLiteral("manual"));
    QCOMPARE(current.size(), 1);
    QVERIFY(editor.isEmpty());
    QVERIFY(store.undo());
    QCOMPARE(store.segmentationMode(), QStringLiteral("ai"));
    QVERIFY(editor.isEmpty());
    QVERIFY(store.redo());
    QVERIFY(editor.isEmpty());
    QVERIFY(store.createProject("Second", "recitation", "portrait", "notSet"));
    QCOMPARE(editor.size(), 1);
    QCOMPARE(store.segmentationMode(), QStringLiteral("ai"));
    QVERIFY(store.openProject(firstId));
    QCOMPARE(editor.size(), 2);
    QCOMPARE(store.segmentationMode(), QStringLiteral("manual"));
    QVERIFY(store.addTrack("audio"));
    QCOMPARE(editor.size(), 3);
}
