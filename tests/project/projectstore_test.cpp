#include "ProjectStoreTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QCryptographicHash>
#include <QtTest>

using namespace ProjectFixtures;

void ProjectStoreTest::managesBinAsset()
{
    QTemporaryDir directory;
    const QByteArray original("fixture media");
    auto manifest = mediaManifest();
    auto asset = manifest.value("assets").toArray().first().toObject();
    asset["sha256"] = QString::fromLatin1(QCryptographicHash::hash(original, QCryptographicHash::Sha256).toHex());
    manifest["assets"] = QJsonArray{asset};
    QVERIFY(!writeManifest(directory, QJsonDocument(manifest).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto placed = store.currentProject();
    QFile replacement(directory.filePath("renamed.mp4"));
    QVERIFY(replacement.open(QIODevice::WriteOnly));
    replacement.write("different");
    replacement.close();
    const auto url = QUrl::fromLocalFile(replacement.fileName());
    store.importMedia(url, assetId);
    QTRY_VERIFY(!store.importing());
    QCOMPARE(store.currentProject(), placed);
    QVERIFY(!store.errorMessage().isEmpty());
    QVERIFY(replacement.open(QIODevice::WriteOnly));
    replacement.write(original);
    replacement.close();
    store.importMedia(url, assetId);
    QTRY_VERIFY(!store.importing());
    const auto relocated = store.currentProject();
    QCOMPARE(relocated.value("clips"), placed.value("clips"));
    QVERIFY(QFile::exists(store.assetUrl(assetId).toLocalFile()));
    QCOMPARE(relocated.value("assets").toList().first().toMap().value("name").toString(), "renamed.mp4");
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("assets"), placed.value("assets"));
    QVERIFY(store.redo());
    QVERIFY(store.removeAsset(assetId));
    for (const auto key : {"assets", "clips", "avLinks"})
        QVERIFY(store.currentProject().value(key).toList().isEmpty());
    QVERIFY(store.undo());
    for (const auto key : {"assets", "clips", "avLinks"})
        QCOMPARE(store.currentProject().value(key), relocated.value(key));
    ProjectStore reopened(directory.path());
    QVERIFY(reopened.openProject(fixtureId));
    QCOMPARE(reopened.currentProject(), store.currentProject());
    QVERIFY(reopened.setTrackLocked(placed.value("tracks").toList().first().toMap().value("id").toString(), true));
    QVERIFY(!reopened.removeAsset(assetId));
    QCOMPARE(reopened.currentProject().value("clips"), placed.value("clips"));
}


QTEST_GUILESS_MAIN(ProjectStoreTest)
