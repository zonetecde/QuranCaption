#include "TimelineDropTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineDropTest::previewsTargetedBinDrop()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 4000000));
    const auto initial = store.currentProject();
    const auto sourceClips = initial.value("clips").toList();
    const QString video = sourceClips[0].toMap().value("trackId").toString();
    const QString audio = sourceClips[1].toMap().value("trackId").toString();
    QSignalSpy changes(&store, &ProjectStore::currentProjectChanged);

    const auto preview = store.previewDrop(assetId, true, 1000000, video, {});
    const auto clips = preview.value("clips").toList();
    QCOMPARE(clips.size(), 4);
    QCOMPARE(preview.value("targetTrackId").toString(), video);
    QCOMPARE(preview.value("tracks").toList().size(), 3);
    QCOMPARE(preview.value("movingIds").toList().size(), 2);
    QVERIFY(!preview.value("trackNames").toMap().value(video).toString().isEmpty());
    QCOMPARE(clips[0].toMap().value("inUs").toLongLong(), 9000000);
    QCOMPARE(clips[0].toMap().value("sourceInUs").toLongLong(), 5000000);
    QCOMPARE(clips[1], sourceClips[1]);
    QCOMPARE(clips[2].toMap().value("trackId").toString(), video);
    QVERIFY(clips[3].toMap().value("trackId").toString() != audio);
    QCOMPARE(changes.size(), 0);

    QVERIFY(store.dropOnTimeline(assetId, true, 1000000, video, {}));
    QCOMPARE(store.currentProject().value("tracks"), preview.value("tracks"));
    QCOMPARE(store.currentProject().value("clips"), preview.value("clips"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
}

void TimelineDropTest::previewsNewTrackDrop()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 2000000));
    const auto initial = store.currentProject();
    const auto sourceClips = initial.value("clips").toList();
    const QString video = sourceClips[0].toMap().value("id").toString();
    const QString audio = sourceClips[1].toMap().value("id").toString();

    QVERIFY(store.previewDrop(audio, false, 3000000, {}, "videoAbove").isEmpty());
    QVERIFY(store.previewDrop(audio, false, 3000000, {}, "unknown").isEmpty());
    const auto above = store.previewDrop(audio, false, 3000000, {}, "audioAbove");
    const auto tracks = above.value("tracks").toList();
    const auto destination = above.value("targetTrackId");
    QCOMPARE(tracks.size(), 3);
    QCOMPARE(tracks[1].toMap().value("id"), destination);
    QCOMPARE(tracks[2], initial.value("tracks").toList()[1]);
    const auto clips = above.value("clips").toList();
    QCOMPARE(clips[0].toMap().value("trackId"), sourceClips[0].toMap().value("trackId"));
    QCOMPARE(clips[0].toMap().value("inUs").toLongLong(), 3000000);
    QCOMPARE(clips[1].toMap().value("trackId"), destination);
    QCOMPARE(clips[1].toMap().value("inUs").toLongLong(), 3000000);
    QVERIFY(above.value("movingIds").toList().contains(video));
    QVERIFY(above.value("movingIds").toList().contains(audio));

    const auto below = store.previewDrop(audio, false, 3000000, {}, "audioBelow");
    QCOMPARE(below.value("tracks").toList().last().toMap().value("id"), below.value("targetTrackId"));
    QCOMPARE(store.currentProject(), initial);

    QVERIFY(store.dropOnTimeline(audio, false, 3000000, {}, "audioAbove"));
    QCOMPARE(store.currentProject().value("tracks"), above.value("tracks"));
    QCOMPARE(store.currentProject().value("clips"), above.value("clips"));
    QCOMPARE(store.currentProject().value("avLinks"), initial.value("avLinks"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));

    const auto videoBelow = store.previewDrop(video, false, 3000000, {}, "videoBelow");
    QVERIFY(!videoBelow.isEmpty());
    const auto videoTracks = videoBelow.value("tracks").toList();
    const auto videoDestination = videoBelow.value("targetTrackId");
    QCOMPARE(videoTracks.first().toMap().value("id"), videoDestination);
    QCOMPARE(videoTracks.first().toMap().value("kind").toString(), QStringLiteral("video"));
    QCOMPARE(videoTracks.mid(1), initial.value("tracks").toList());
    QCOMPARE(videoBelow.value("clips").toList()[1].toMap().value("trackId"), sourceClips[1].toMap().value("trackId"));
    QVERIFY(store.dropOnTimeline(video, false, 3000000, {}, "videoBelow"));
    QCOMPARE(store.currentProject().value("tracks"), videoBelow.value("tracks"));
    QCOMPARE(store.currentProject().value("clips"), videoBelow.value("clips"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
}

void TimelineDropTest::dropsSelectionOntoNewSubtitleTrack_data()
{
    QTest::addColumn<QString>("edge");
    QTest::newRow("below") << QStringLiteral("subtitleBelow");
    QTest::newRow("above") << QStringLiteral("subtitleAbove");
}

void TimelineDropTest::dropsSelectionOntoNewSubtitleTrack()
{
    QFETCH(QString, edge);
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const QString first = store.saveSubtitle({}, "First", 1000000, 2000000);
    const QString second = store.saveSubtitle({}, "Second", 2500000, 3500000);
    QVERIFY(!first.isEmpty() && !second.isEmpty());
    QVERIFY(store.importSubtitles({QVariantMap{{"inUs", 500000}, {"outUs", 750000}, {"text", "Upper cue"}}}));
    const auto initial = store.currentProject();
    const auto tracks = initial.value("tracks").toList();
    const QVariantList selection{first, second};

    const auto preview = store.previewDrop(first, false, 3000000, {}, edge, selection);
    QVERIFY(!preview.isEmpty());
    const auto projectedTracks = preview.value("tracks").toList();
    const auto destination = preview.value("targetTrackId");
    QCOMPARE(projectedTracks.size(), tracks.size() + 1);
    const auto index = edge == "subtitleAbove" ? tracks.size() : 2;
    QCOMPARE(projectedTracks[index].toMap().value("id"), destination);
    QCOMPARE(projectedTracks[index].toMap().value("kind").toString(), QStringLiteral("subtitle"));
    QCOMPARE(projectedTracks.mid(0, index) + projectedTracks.mid(index + 1), tracks);
    const auto clips = preview.value("clips").toList();
    QCOMPARE(clips[2].toMap().value("trackId"), destination);
    QCOMPARE(clips[3].toMap().value("trackId"), destination);
    QCOMPARE(clips[3].toMap().value("inUs").toLongLong(), 4500000);
    QCOMPARE(clips.last(), initial.value("clips").toList().last());
    QCOMPARE(store.currentProject(), initial);

    QVERIFY(store.dropOnTimeline(first, false, 3000000, {}, edge, selection));
    QCOMPARE(store.currentProject().value("tracks"), preview.value("tracks"));
    QCOMPARE(store.currentProject().value("clips"), preview.value("clips"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QVERIFY(store.redo());
    QCOMPARE(store.currentProject().value("tracks"), preview.value("tracks"));
}
