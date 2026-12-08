#include "TimelineClipTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineClipTest::editsOverlappingMedia()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());

    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 4000000));
    QVERIFY(store.insertAsset(assetId, 6000000));
    QCOMPARE(store.currentProject().value("tracks").toList().size(), 4);
    const auto initialClips = store.currentProject().value("clips").toList();
    QCOMPARE(initialClips.size(), 4);
    const QString video = initialClips[0].toMap().value("id").toString();
    const QString audio = initialClips[1].toMap().value("id").toString();
    QVERIFY(store.moveClip(video, 2000000));
    QVERIFY(store.trimClip(video, true, 3000000));
    const auto trimmed = store.currentProject().value("clips").toList();
    for (const int index : {0, 1}) {
        QCOMPARE(trimmed[index].toMap().value("inUs").toLongLong(), 3000000);
        QCOMPARE(trimmed[index].toMap().value("outUs").toLongLong(), 10000000);
        QCOMPARE(trimmed[index].toMap().value("sourceInUs").toLongLong(), 1000000);
    }
    QCOMPARE(trimmed[2].toMap().value("inUs").toLongLong(), 6000000);

    QVERIFY(store.unlinkClip(video));
    QVERIFY(store.moveClip(audio, 3500000));
    const auto moved = store.currentProject().value("clips").toList();
    QCOMPARE(moved[0].toMap().value("inUs").toLongLong(), 3000000);
    QCOMPARE(moved[1].toMap().value("inUs").toLongLong(), 3500000);
    QVERIFY(store.canUndo());
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList(), trimmed);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("avLinks").toList().size(), 2);
    QVERIFY(store.canRedo());
    QVERIFY(store.redo());
    QCOMPARE(store.currentProject().value("avLinks").toList().size(), 1);
    QVERIFY(store.redo());
    QCOMPARE(store.currentProject().value("clips").toList(), moved);

    ProjectStore restarted(directory.path());
    QVERIFY2(restarted.openProject(fixtureId), qPrintable(restarted.errorMessage()));
    QCOMPARE(restarted.currentProject(), store.currentProject());
    QVERIFY(!restarted.canUndo());
}

void TimelineClipTest::reportsLinkedTrimBounds()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    auto project = mediaManifest();
    auto asset = project.value("assets").toArray().first().toObject();
    auto streams = asset.value("streams").toArray();
    auto audioStream = streams[1].toObject();
    audioStream["durationUs"] = 4000000;
    audioStream["startUs"] = 1000000;
    streams[1] = audioStream;
    asset["streams"] = streams;
    project["assets"] = QJsonArray{asset};
    QVERIFY(!writeManifest(directory, QJsonDocument(project).toJson()).isEmpty());

    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 2000000));
    const auto initial = store.currentProject().value("clips").toList();
    const QString video = initial[0].toMap().value("id").toString();
    const QString audio = initial[1].toMap().value("id").toString();

    QVariantMap bounds;
    QVERIFY(QMetaObject::invokeMethod(&store, "trimBounds", Qt::DirectConnection,
                                      Q_RETURN_ARG(QVariantMap, bounds), Q_ARG(QString, QString()), Q_ARG(bool, true)));
    QVERIFY(bounds.isEmpty());
    QVERIFY(QMetaObject::invokeMethod(&store, "trimBounds", Qt::DirectConnection,
                                      Q_RETURN_ARG(QVariantMap, bounds), Q_ARG(QString, video), Q_ARG(bool, true)));
    QCOMPARE(bounds.value("minUs").toLongLong(), 2000000);
    QCOMPARE(bounds.value("maxUs").toLongLong(), 5999000);
    QVERIFY(store.trimClip(video, true, 0));
    QVERIFY(store.trimClip(video, false, 12000000));
    QCOMPARE(store.currentProject().value("clips").toList(), initial);

    QVERIFY(store.trimClip(video, true, 3000000));
    QVERIFY(store.moveClip(video, 500000));
    QVERIFY(QMetaObject::invokeMethod(&store, "trimBounds", Qt::DirectConnection,
                                      Q_RETURN_ARG(QVariantMap, bounds), Q_ARG(QString, audio), Q_ARG(bool, true)));
    QCOMPARE(bounds.value("minUs").toLongLong(), 1000000);
    QVERIFY(store.trimClip(audio, true, 0));
    const auto extended = store.currentProject().value("clips").toList();
    QCOMPARE(extended[0].toMap().value("inUs").toLongLong(), 0);
    QCOMPARE(extended[1].toMap().value("inUs").toLongLong(), bounds.value("minUs").toLongLong());
}
