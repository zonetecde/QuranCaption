#include "TimelineClipTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void TimelineClipTest::duplicatesLinkedMedia()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto initial = store.currentProject();
    const auto originals = initial.value("clips").toList();
    const auto oldLink = initial.value("avLinks").toList().first().toMap();
    const QVariantList selection{oldLink.value("videoClipId")};
    QVariantList copied;
    QVERIFY(QMetaObject::invokeMethod(&store, "duplicateClips", Q_RETURN_ARG(QVariantList, copied),
                                      Q_ARG(QVariantList, selection), Q_ARG(qint64, 2000000)));
    QCOMPARE(copied.size(), 2);
    const auto saved = store.currentProject();
    const auto result = saved.value("clips").toList();
    const auto links = saved.value("avLinks").toList();
    QCOMPARE(result.size(), 4);
    QCOMPARE(result.mid(0, 2), originals);
    QCOMPARE(links.size(), 2);
    QCOMPARE(links.first().toMap(), oldLink);
    const auto newLink = links.last().toMap();
    QVERIFY(newLink.value("id") != oldLink.value("id"));
    QVERIFY(copied.contains(newLink.value("videoClipId")) && copied.contains(newLink.value("audioClipId")));
    for (const QVariant &entry : result.mid(2)) {
        const auto part = entry.toMap();
        QCOMPARE(part.value("inUs").toLongLong(), 2000000);
        QCOMPARE(part.value("outUs").toLongLong(), 10000000);
        QCOMPARE(part.value("sourceInUs").toLongLong(), 0);
    }
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
    QVERIFY(store.redo());
    QCOMPARE(store.currentProject().value("avLinks"), saved.value("avLinks"));
}

void TimelineClipTest::pastesMixedSelectionAfterCut()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto subtitle = store.saveSubtitle({}, "Caption", 1000000, 2000000);
    QVERIFY(!subtitle.isEmpty());
    QVERIFY(store.setSubtitleTranslation(subtitle, "fr", "Traduction"));
    const auto original = store.currentProject();
    const auto originalLink = original.value("avLinks").toList().constFirst().toMap();
    const QVariantList selection{originalLink.value("videoClipId"), subtitle};
    const auto clipboard = store.copyClips(selection);
    QCOMPARE(clipboard.value("clips").toList().size(), 3);
    QCOMPARE(store.currentProject(), original);

    QVERIFY(store.removeClips(selection));
    const auto cut = store.currentProject();
    QVERIFY(cut.value("clips").toList().isEmpty());
    QVERIFY(cut.value("avLinks").toList().isEmpty());

    const auto pasted = store.pasteClips(clipboard, 5000000);
    QCOMPARE(pasted.size(), 3);
    const auto project = store.currentProject();
    const auto clips = project.value("clips").toList();
    const auto link = project.value("avLinks").toList().constFirst().toMap();
    QVERIFY(pasted.contains(link.value("videoClipId")));
    QVERIFY(pasted.contains(link.value("audioClipId")));
    QVERIFY(link.value("id") != originalLink.value("id"));
    for (const QVariant &entry : clips) {
        const auto clip = entry.toMap();
        if (clip.contains("assetId")) {
            QCOMPARE(clip.value("inUs").toLongLong(), 5000000);
            QCOMPARE(clip.value("sourceInUs").toLongLong(), 0);
        } else {
            QCOMPARE(clip.value("inUs").toLongLong(), 6000000);
            QCOMPARE(clip.value("outUs").toLongLong(), 7000000);
            QCOMPARE(clip.value("translations").toList().constFirst().toMap().value("text").toString(),
                     QStringLiteral("Traduction"));
        }
    }
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), cut.value("clips"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), original.value("clips"));
    QCOMPARE(store.pasteClips(clipboard, 12000000).size(), 3);
    QVERIFY(store.createProject("Other", "captionVideo", "portrait", "notSet"));
    QVERIFY(store.pasteClips(clipboard, 0).isEmpty());
    QVERIFY(store.currentProject().value("clips").toList().isEmpty());
}
