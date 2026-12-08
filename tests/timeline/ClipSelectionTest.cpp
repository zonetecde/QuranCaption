#include "TimelineClipTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineClipTest::protectsLockedTracks()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto initial = store.currentProject();
    const auto clips = initial.value("clips").toList();
    const auto link = initial.value("avLinks").toList().first().toMap();
    const QString audio = link.value("audioClipId").toString();
    const QString video = link.value("videoClipId").toString();
    /** Finds the original track of an imported occurrence. */
    const auto track = [&clips](const QString &id) {
        for (const QVariant &entry : clips) {
            const auto clip = entry.toMap();
            if (clip.value("id").toString() == id)
                return clip.value("trackId").toString();
        }
        return QString{};
    };
    const QString audioTrack = track(audio);
    const QString videoTrack = track(video);
    bool changed = false;
    QVERIFY(QMetaObject::invokeMethod(&store, "setTrackLocked", Q_RETURN_ARG(bool, changed),
                                      Q_ARG(QString, audioTrack), Q_ARG(bool, true)));
    QVERIFY(changed);
    const auto locked = store.currentProject();
    QVERIFY(store.trimBounds(video, false).isEmpty());
    QVERIFY(!store.trimClip(video, false, 6000000));
    QVERIFY(!store.trimClip(video, true, 1000000));
    QVERIFY(!store.moveClip(video, 1000000));
    QVERIFY(!store.splitClips({video}, 3000000));
    QVERIFY(!store.removeClip(video));
    QVERIFY(!store.unlinkClip(video));
    QVERIFY(!store.removeTrack(videoTrack));
    QVERIFY(!store.dropOnTimeline(assetId, true, 1000000, videoTrack, {}));
    QCOMPARE(store.currentProject(), locked);

    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
    QVERIFY(store.trimClip(video, false, 6000000));
}

void TimelineClipTest::deletesSelectedClips()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto initial = store.currentProject();
    const QString audio = initial.value("clips").toList()[1].toMap().value("id").toString();
    QVERIFY(store.removeClip(audio));
    QVERIFY(store.currentProject().value("clips").toList().isEmpty());
    QVERIFY(store.currentProject().value("avLinks").toList().isEmpty());
    QCOMPARE(store.currentProject().value("assets"), initial.value("assets"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QVERIFY(store.unlinkClip(audio));
    QVERIFY(store.removeClip(audio));
    QCOMPARE(store.currentProject().value("clips").toList(), QVariantList{initial.value("clips").toList()[0]});
}

void TimelineClipTest::trimsAndDeletesMultipleClips()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    QVERIFY(store.insertAsset(assetId, 15000000));
    const auto source = store.currentProject().value("clips").toList();
    const QString first = source[0].toMap().value("id").toString();
    const QString second = source[2].toMap().value("id").toString();
    QVERIFY(store.unlinkClip(first));
    QVERIFY(store.unlinkClip(second));
    const QVariantList selection{first, second};
    const auto beforeTrim = store.currentProject().value("clips");
    QVERIFY(store.trimClip(first, false, 6500000, selection));
    const auto trimmed = store.currentProject().value("clips").toList();
    QCOMPARE(trimmed[0].toMap().value("outUs").toLongLong(), 6500000);
    QCOMPARE(trimmed[2].toMap().value("outUs").toLongLong(), 21500000);
    QCOMPARE(trimmed[1], source[1]);
    QCOMPARE(trimmed[3], source[3]);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), beforeTrim);
    QVERIFY(store.removeClips(selection));
    QCOMPARE(store.currentProject().value("clips").toList(), (QVariantList{source[1], source[3]}));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), beforeTrim);
}
