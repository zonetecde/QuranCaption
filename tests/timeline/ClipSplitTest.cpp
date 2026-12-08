#include "TimelineClipTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineClipTest::splitsLinkedMediaAndSubtitle()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto initialLink = store.currentProject().value("avLinks").toList().first().toMap();
    const QString subtitle = saveSubtitle(store, {}, "A cue", 500000, 6000000);
    QVERIFY(!subtitle.isEmpty());
    const auto initial = store.currentProject();
    const QVariantList selection{initialLink.value("videoClipId"), subtitle};

    /** Invokes the model entry point used by the timeline and its keyboard shortcut. */
    const auto split = [&store, &selection](qint64 time) {
        bool result = false;
        QMetaObject::invokeMethod(&store, "splitClips", Q_RETURN_ARG(bool, result),
                                  Q_ARG(QVariantList, selection), Q_ARG(qint64, time));
        return result;
    };
    QVERIFY(!split(0));
    QCOMPARE(store.currentProject(), initial);
    QVERIFY(split(4000000));
    const auto revised = store.currentProject();
    const auto clips = revised.value("clips").toList();
    const auto links = revised.value("avLinks").toList();
    QCOMPARE(clips.size(), 6);
    QCOMPARE(links.size(), 2);
    QCOMPARE(links.first().toMap(), initialLink);
    const auto rightLink = links.last().toMap();
    QVERIFY(rightLink.value("id") != initialLink.value("id"));
    QVERIFY(rightLink.value("videoClipId") != initialLink.value("videoClipId"));
    QVERIFY(rightLink.value("audioClipId") != initialLink.value("audioClipId"));
    for (const QVariant &entry : clips) {
        const auto part = entry.toMap();
        if (part.value("inUs").toLongLong() < 4000000)
            QCOMPARE(part.value("outUs").toLongLong(), 4000000);
        else if (part.contains("assetId"))
            QCOMPARE(part.value("sourceInUs").toLongLong(), 4000000);
        else
            QVERIFY(!part.contains("sourceInUs"));
    }
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QCOMPARE(store.currentProject().value("avLinks"), initial.value("avLinks"));
    QVERIFY(store.redo());
    QCOMPARE(store.currentProject().value("clips"), revised.value("clips"));
    QCOMPARE(store.currentProject().value("avLinks"), revised.value("avLinks"));
}

void TimelineClipTest::extendsASeparatelyCutRightEdge()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto original = store.currentProject().value("clips").toList();
    const auto video = original[0].toMap();
    const QString videoId = video.value("id").toString();
    QVERIFY(store.dropOnTimeline(assetId, true, 4000000, video.value("trackId").toString(), {}));
    const QString overlay = store.currentProject().value("clips").toList()[2].toMap().value("id").toString();
    QVERIFY(store.dropOnTimeline(overlay, false, 4000000, {}, "videoAbove"));
    const auto shortenedProject = store.currentProject();
    const auto shortened = shortenedProject.value("clips").toList();
    QCOMPARE(shortened[0].toMap().value("outUs").toLongLong(), 4000000);
    QCOMPARE(shortened[1], original[1]);
    const auto bounds = store.trimBounds(videoId, false);
    QCOMPARE(bounds.value("maxUs").toLongLong(), 8000000);
    QCOMPARE(bounds.value("clipIds").toList(), QVariantList{videoId});
    QVERIFY(store.trimClip(videoId, false, 6500000));
    const auto extended = store.currentProject().value("clips").toList();
    QCOMPARE(extended[0].toMap().value("outUs").toLongLong(), 6500000);
    QCOMPARE(extended[1], original[1]);
    QCOMPARE(store.currentProject().value("avLinks"), shortenedProject.value("avLinks"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), shortenedProject.value("clips"));
}
