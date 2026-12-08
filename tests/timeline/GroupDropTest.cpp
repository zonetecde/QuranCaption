#include "TimelineDropTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineDropTest::movesSelectionWithoutOverwritingItsGap()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const QString first = store.currentProject().value("clips").toList()[0].toMap().value("id").toString();
    QVERIFY(store.unlinkClip(first));
    QVERIFY(store.trimClip(first, false, 2000000));
    QVERIFY(store.insertAsset(assetId, 4000000));
    const QString second = store.currentProject().value("clips").toList()[2].toMap().value("id").toString();
    QVERIFY(store.unlinkClip(second));
    QVERIFY(store.trimClip(second, false, 6000000));
    QVERIFY(store.insertAsset(assetId, 0));

    const auto initial = store.currentProject();
    const auto clips = initial.value("clips").toList();
    const QString destination = clips[4].toMap().value("trackId").toString();
    const QVariantList selection{first, second};
    const auto preview = store.previewDrop(first, false, 0, destination, {}, selection);
    const auto projected = preview.value("clips").toList();
    QCOMPARE(projected.size(), 7);
    QCOMPARE(projected[0].toMap().value("trackId").toString(), destination);
    QCOMPARE(projected[2].toMap().value("trackId").toString(), destination);
    QCOMPARE(projected[4].toMap().value("inUs").toLongLong(), 2000000);
    QCOMPARE(projected[4].toMap().value("outUs").toLongLong(), 4000000);
    QCOMPARE(projected[5].toMap().value("inUs").toLongLong(), 6000000);
    QCOMPARE(projected[5].toMap().value("outUs").toLongLong(), 8000000);
    QCOMPARE(projected[5].toMap().value("sourceInUs").toLongLong(), 6000000);
    QCOMPARE(store.currentProject(), initial);
    QVERIFY(store.dropOnTimeline(first, false, 0, destination, {}, selection));
    QCOMPARE(store.currentProject().value("clips").toList(), projected);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
}

void TimelineDropTest::movesSelectionWithItsTrackOffsets()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(minimalManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    for (int i = 0; i < 6; ++i) {
        const auto start = (i + 1) * 1000000;
        QVERIFY(store.importSubtitles({QVariantMap{{"inUs", start}, {"outUs", start + 500000},
                                                  {"text", "Caption"}}}));
    }

    const auto initial = store.currentProject();
    const auto tracks = initial.value("tracks").toList();
    const auto clips = initial.value("clips").toList();
    const QString lower = clips[1].toMap().value("id").toString();
    const QString upper = clips[3].toMap().value("id").toString();
    const QVariantList selection{lower, upper};
    const QString below = tracks[0].toMap().value("id").toString();
    const QString middle = tracks[2].toMap().value("id").toString();
    const QString above = tracks[4].toMap().value("id").toString();
    const QString top = tracks[5].toMap().value("id").toString();

    const auto down = store.previewDrop(lower, false, 20000000, below, {}, selection)
                          .value("clips").toList();
    QCOMPARE(down.size(), clips.size());
    QCOMPARE(down[1].toMap().value("trackId").toString(), below);
    QCOMPARE(down[3].toMap().value("trackId").toString(), middle);
    QVERIFY(store.previewDrop(lower, false, 20000000, top, {}, selection).isEmpty());

    QVERIFY(store.setTrackLocked(middle, true));
    const auto locked = store.currentProject();
    QVERIFY(store.previewDrop(upper, false, 20000000, above, {}, selection).isEmpty());
    QVERIFY(!store.dropOnTimeline(upper, false, 20000000, above, {}, selection));
    QCOMPARE(store.currentProject(), locked);
    QVERIFY(store.undo());

    const auto up = store.previewDrop(upper, false, 20000000, above, {}, selection)
                        .value("clips").toList();
    QCOMPARE(up.size(), clips.size());
    QCOMPARE(up[1].toMap().value("trackId").toString(), middle);
    QCOMPARE(up[3].toMap().value("trackId").toString(), above);
    QCOMPARE(up[1].toMap().value("inUs").toLongLong(), 18000000);
    QCOMPARE(up[3].toMap().value("inUs").toLongLong(), 20000000);
    QVERIFY(store.dropOnTimeline(upper, false, 20000000, above, {}, selection));
    QCOMPARE(store.currentProject().value("clips").toList(), up);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList(), clips);
}
