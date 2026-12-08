#include "TimelineClipTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineClipTest::togglesManualClipGroups()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    QVERIFY(store.insertAsset(assetId, 12000000));
    const auto initial = store.currentProject().value("clips").toList();
    QVariantList ids;
    for (const auto &clip : initial)
        ids.append(clip.toMap().value("id"));
    QVariantList selection{ids[0], ids[2]};
    QVERIFY(store.toggleClipLink(selection));
    const auto grouped = store.currentProject();
    const auto links = grouped.value("avLinks").toList();
    QCOMPARE(links.size(), 1);
    QCOMPARE(links.first().toMap().value("clipIds").toList().size(), 4);
    selection = {ids[1]};
    QVERIFY(store.toggleClipLink(selection));
    QVERIFY(store.currentProject().value("avLinks").toList().isEmpty());
    QVERIFY(store.undo());
    QVERIFY(store.removeClip(ids[2].toString()));
    QVERIFY(store.currentProject().value("clips").toList().isEmpty());
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), grouped.value("clips"));
}
