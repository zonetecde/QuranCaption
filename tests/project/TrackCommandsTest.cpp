#include "EditSessionTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void EditSessionTest::namesTimelineTracks()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    QVERIFY(store.insertAsset(assetId, 0));
    auto tracks = store.currentProject().value("tracks").toList();
    const QString firstVideo = tracks[0].toMap().value("id").toString();
    const QString secondVideo = tracks[2].toMap().value("id").toString();
    const auto firstName = store.trackName(firstVideo);
    const auto secondName = store.trackName(secondVideo);
    QVERIFY(!firstName.isEmpty());
    QVERIFY(!secondName.isEmpty());
    QVERIFY(firstName != secondName);
    QVERIFY(store.renameTrack(firstVideo, "  Camera  "));
    QVERIFY(!store.renameTrack(secondVideo, "camera"));
    QVERIFY(!store.renameTrack(secondVideo, "  "));
    QVERIFY(store.addTrack("video"));
    tracks = store.currentProject().value("tracks").toList();
    QCOMPARE(tracks.size(), 5);
    QCOMPARE(tracks[0].toMap().value("name").toString(), QString("Camera"));
    QCOMPARE(store.trackName(secondVideo), secondName);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("tracks").toList().size(), 4);
    ProjectStore restarted(directory.path());
    QVERIFY(restarted.openProject(fixtureId));
    QCOMPARE(restarted.currentProject().value("tracks").toList()[0].toMap().value("name").toString(),
             QString("Camera"));
}

void EditSessionTest::changesTrackOrderAndDeletesOnlyThatTrack()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    QVERIFY(store.addTrack("video"));
    QVERIFY(store.addTrack("audio"));
    const auto initial = store.currentProject();
    const auto tracks = initial.value("tracks").toList();
    const auto clips = initial.value("clips").toList();
    const QString video = tracks[0].toMap().value("id").toString();
    const QString audio = tracks[1].toMap().value("id").toString();
    QVERIFY(store.moveTrack(video, -1));
    QCOMPARE(store.currentProject().value("tracks").toList(), (QVariantList{tracks[2], tracks[1], tracks[0], tracks[3]}));
    QVERIFY(store.moveTrack(audio, 1));
    QCOMPARE(store.currentProject().value("tracks").toList(), (QVariantList{tracks[2], tracks[3], tracks[0], tracks[1]}));
    QVERIFY(store.removeTrack(video));
    QCOMPARE(store.currentProject().value("tracks").toList(), (QVariantList{tracks[2], tracks[3], tracks[1]}));
    QCOMPARE(store.currentProject().value("clips").toList(), QVariantList{clips[1]});
    QVERIFY(store.currentProject().value("avLinks").toList().isEmpty());
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QCOMPARE(store.currentProject().value("avLinks"), initial.value("avLinks"));
}

void EditSessionTest::addsEmptySubtitleTrack()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(minimalManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    const auto initial = store.currentProject();
    QVERIFY(store.addTrack("subtitle"));
    const auto added = store.currentProject();
    const auto tracks = added.value("tracks").toList();
    QCOMPARE(tracks.size(), 1);
    QCOMPARE(tracks.first().toMap().value("kind").toString(), QStringLiteral("subtitle"));
    QVERIFY(!tracks.first().toMap().value("id").toString().isEmpty());
    QCOMPARE(added.value("clips"), initial.value("clips"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
    QVERIFY(store.redo());
    QCOMPARE(store.currentProject().value("tracks"), added.value("tracks"));
}
