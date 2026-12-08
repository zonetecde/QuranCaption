#include "TimelineDropTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

#include <algorithm>

using namespace ProjectFixtures;

void TimelineDropTest::overwritesDestinationTrack()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 4000000));
    QVERIFY(store.insertAsset(assetId, 2000000));
    const auto initial = store.currentProject().value("clips").toList();
    const auto track = initial[0].toMap().value("trackId");
    const QString moving = initial[2].toMap().value("id").toString();
    QVERIFY(store.unlinkClip(moving));

    QVERIFY(store.moveClip(moving, 1000000, track.toString()));
    const auto clips = store.currentProject().value("clips").toList();
    QCOMPARE(clips.size(), 4);
    QCOMPARE(clips[0].toMap().value("inUs").toLongLong(), 9000000);
    QCOMPARE(clips[0].toMap().value("sourceInUs").toLongLong(), 5000000);
    QCOMPARE(clips[2].toMap().value("inUs").toLongLong(), 1000000);
    QCOMPARE(clips[2].toMap().value("trackId"), track);
    QCOMPARE(clips[1], initial[1]);
    QCOMPARE(clips[3], initial[3]);
    QCOMPARE(store.currentProject().value("avLinks").toList().size(), 1);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList(), initial);
}

void TimelineDropTest::overwritesOnlyOccupiedRanges()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto initial = store.currentProject().value("clips").toList();
    const QVariantMap sourceVideo = initial[0].toMap();
    const QVariantMap sourceAudio = initial[1].toMap();
    const QString movingVideo = initial[2].toMap().value("id").toString();
    const auto movingAudio = initial[3];
    const QString destination = sourceVideo.value("trackId").toString();

    QVERIFY(store.previewMove(movingVideo, 0, sourceAudio.value("trackId").toString()).isEmpty());
    const auto adjacent = store.previewMove(movingVideo, 8000000, destination);
    QCOMPARE(adjacent.size(), 4);
    QCOMPARE(adjacent[0], initial[0]);
    QCOMPARE(adjacent[1], initial[1]);

    QVERIFY(store.moveClip(movingVideo, 0, destination));
    const auto clips = store.currentProject().value("clips").toList();
    QCOMPARE(clips.size(), 3);
    QCOMPARE(clips[0].toMap(), sourceAudio);
    QCOMPARE(clips[1].toMap().value("trackId").toString(), destination);
    QCOMPARE(clips[2], movingAudio);
    const auto links = store.currentProject().value("avLinks").toList();
    QCOMPARE(links.size(), 1);
    QCOMPARE(links[0].toMap().value("videoClipId").toString(), movingVideo);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList(), initial);
}

void TimelineDropTest::previewsAndOverwritesLinkedTracks()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    const QString manifestPath = writeManifest(directory, QJsonDocument(mediaManifest()).toJson());
    QVERIFY(!manifestPath.isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    QVERIFY(store.insertAsset(assetId, 9000000));
    const auto initial = store.currentProject().value("clips").toList();
    const QString moving = initial[2].toMap().value("id").toString();
    QVERIFY(store.trimClip(moving, false, 12000000));
    const auto before = store.currentProject();
    QSignalSpy changes(&store, &ProjectStore::currentProjectChanged);

    const auto preview = store.previewMove(moving, 2000000, {});
    QCOMPARE(preview.size(), 6);
    QCOMPARE(preview[0].toMap().value("outUs").toLongLong(), 2000000);
    QCOMPARE(preview[1].toMap().value("inUs").toLongLong(), 5000000);
    QCOMPARE(preview[1].toMap().value("sourceInUs").toLongLong(), 5000000);
    QCOMPARE(preview[3].toMap().value("inUs").toLongLong(), 5000000);
    QCOMPARE(preview[4].toMap().value("inUs").toLongLong(), 2000000);
    QCOMPARE(preview[5].toMap().value("inUs").toLongLong(), 2000000);

    const auto nextPreview = store.previewMove(moving, 2500000, {});
    QCOMPARE(nextPreview[1].toMap().value("id"), preview[1].toMap().value("id"));
    QCOMPARE(nextPreview[3].toMap().value("id"), preview[3].toMap().value("id"));
    QCOMPARE(changes.size(), 0);
    QCOMPARE(store.currentProject(), before);
    QVERIFY(store.moveClip(moving, 2000000));
    QCOMPARE(store.currentProject().value("clips").toList(), preview);
    const auto links = store.currentProject().value("avLinks").toList();
    QCOMPARE(links.size(), 3);
    QVERIFY(std::any_of(links.cbegin(), links.cend(), [&](const QVariant &entry) {
        const auto link = entry.toMap();
        return link.value("videoClipId") == preview[1].toMap().value("id")
            && link.value("audioClipId") == preview[3].toMap().value("id");
    }));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), before.value("clips"));
    QCOMPARE(store.currentProject().value("avLinks"), before.value("avLinks"));
}
