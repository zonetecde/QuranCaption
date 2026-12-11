#include "TimelineClipTest.h"
#include "fixtures/ProjectFixtures.h"
#include "project/document/TimelineQueries.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineClipTest::editsAudioWithBoundSubtitles()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto audio = store.currentProject().value("avLinks").toList().first().toMap().value("audioClipId").toString();
    const QVariantMap content{{"kind", "freeText"}, {"text", "Caption"}, {"language", "en"}};
    const auto first = store.appendSubtitleContent(content, 4000000, 1000000);
    const auto second = store.appendSubtitleContent(content, 7000000, 5000000);
    QVERIFY(!first.isEmpty() && !second.isEmpty());
    /** Reads the occurrence after a timeline command publishes a new project revision. */
    const auto clip = [&store](const QString &id) {
        return ProjectData::byId(store.currentProject().value("clips").toList(), id);
    };
    QCOMPARE(clip(first).value("audioClipId").toString(), audio);
    QCOMPARE(clip(second).value("audioClipId").toString(), audio);
    QVERIFY(store.canUnbindSubtitles(first));
    const auto initial = store.currentProject().value("clips");

    const auto track = clip(audio).value("trackId").toString();
    const auto preview = store.previewDrop(audio, false, 2000000, track, {});
    QVERIFY(preview.value("movingIds").toList().contains(first));
    QVERIFY(store.dropOnTimeline(audio, false, 2000000, track, {}));
    QCOMPARE(store.currentProject().value("clips"), preview.value("clips"));
    QCOMPARE(clip(first).value("inUs").toLongLong(), 3000000);
    QCOMPARE(clip(second).value("inUs").toLongLong(), 7000000);
    QVERIFY(store.trimClip(audio, true, 4000000));
    QCOMPARE(clip(first).value("inUs").toLongLong(), 4000000);
    QCOMPARE(clip(second).value("inUs").toLongLong(), 7000000);
    QVERIFY(store.splitClips({audio}, 5000000));
    const auto rightAudio = store.currentProject().value("avLinks").toList().last().toMap().value("audioClipId").toString();
    QCOMPARE(clip(first).value("outUs").toLongLong(), 5000000);
    QCOMPARE(clip(first).value("audioClipId").toString(), audio);
    QCOMPARE(clip(second).value("audioClipId").toString(), rightAudio);
    QString rightCue;
    for (const auto &entry : store.currentProject().value("clips").toList()) {
        const auto candidate = entry.toMap();
        if (candidate.value("audioClipId") == rightAudio && candidate.value("inUs").toLongLong() == 5000000)
            rightCue = candidate.value("id").toString();
    }
    QVERIFY(!rightCue.isEmpty());
    QCOMPARE(clip(rightCue).value("outUs").toLongLong(), 6000000);

    QVERIFY(store.unbindSubtitles(rightCue));
    QVERIFY(!clip(rightCue).contains("audioClipId") && !clip(second).contains("audioClipId"));
    QCOMPARE(clip(first).value("audioClipId").toString(), audio);
    QVERIFY(store.canBindSubtitles({audio, first, rightCue}));
    QVERIFY(store.bindSubtitles({audio, first, rightCue}));
    QCOMPARE(clip(rightCue).value("audioClipId").toString(), audio);
    QCOMPARE(clip(first).value("audioClipId").toString(), audio);
    QVERIFY(!store.canBindSubtitles({rightAudio, rightCue, second}));
    QVERIFY(store.undo());
    QVERIFY(!store.bindSubtitles({audio, rightAudio, rightCue}));
    const QVariantList binding{rightCue, rightAudio, second};
    QVERIFY(store.canBindSubtitles(binding));
    const auto avLinks = store.currentProject().value("avLinks");
    QVERIFY(store.bindSubtitles(binding));
    QCOMPARE(clip(rightCue).value("audioClipId").toString(), rightAudio);
    QCOMPARE(clip(second).value("audioClipId").toString(), rightAudio);
    QCOMPARE(store.currentProject().value("avLinks"), avLinks);
    QVERIFY(!store.canBindSubtitles(binding));
    QVERIFY(store.undo());
    QVERIFY(!clip(second).contains("audioClipId"));
    QVERIFY(store.undo());
    QCOMPARE(clip(second).value("audioClipId").toString(), rightAudio);
    QVERIFY(store.removeClip(rightAudio));
    QVERIFY(clip(second).isEmpty() && clip(rightCue).isEmpty());
    QVERIFY(store.undo());
    QVERIFY(store.undo());
    QVERIFY(store.undo());
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial);

    const auto copies = store.duplicateClips({audio}, 12000000);
    QCOMPARE(copies.size(), 4);
    const auto copiedAudio = store.currentProject().value("avLinks").toList().last().toMap().value("audioClipId");
    QCOMPARE(clip(copies[2].toString()).value("audioClipId"), copiedAudio);
    QCOMPARE(clip(copies[3].toString()).value("audioClipId"), copiedAudio);
    QVERIFY(store.undo());

    const auto captionTrack = clip(second).value("trackId").toString();
    QVERIFY(store.setTrackLocked(captionTrack, true));
    QVERIFY(store.previewDrop(assetId, true, 6000000, track, {}).isEmpty());
    QVERIFY(!store.removeClip(audio));
    QVERIFY(store.setTrackLocked(captionTrack, false));
    const auto overwrite = store.previewDrop(assetId, true, 6000000, track, {});
    QVERIFY(!overwrite.isEmpty());
    QVERIFY(store.dropOnTimeline(assetId, true, 6000000, track, {}));
    QCOMPARE(store.currentProject().value("clips"), overwrite.value("clips"));
    QCOMPARE(clip(first).value("outUs").toLongLong(), 4000000);
    QCOMPARE(clip(second).value("outUs").toLongLong(), 6000000);
    QCOMPARE(clip(second).value("audioClipId").toString(), audio);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial);

    ProjectStore reopened(directory.path());
    QVERIFY(reopened.openProject(fixtureId));
    QCOMPARE(reopened.currentProject().value("clips"), initial);
}
