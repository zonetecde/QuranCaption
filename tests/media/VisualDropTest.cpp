#include "fixtures/ProjectFixtures.h"
#include "media/sources/MediaAcquisition.h"
#include "media/sources/SourcePlacement.h"
#include "project/session/EditSession.h"
#include <QTest>

class VisualDropTest : public QObject
{
    Q_OBJECT
private slots:
    /** Projects a silent visual before probing, then places both actual streams as one undoable drop. */
    void previewAndPlace()
    {
        QTemporaryDir directory;
        EditSession session(directory.path());
        QVERIFY(session.createProject("Drop", "captionVideo", "portrait", "notSet"));
        auto project = session.currentProject();
        const auto assets = ProjectFixtures::mediaManifest().value("assets").toArray().toVariantList();
        const auto asset = assets.first().toMap();
        const QVariantMap source{{"type", "video"}, {"provider", "pexels"}, {"sourceId", "7"}, {"duration", 8}};
        const SourcePlacement::Drop target{project, {}, "videoAbove"};
        const auto preview = SourcePlacement::previewDrop(project, source, 2000000, {}, target.newTrack);
        QCOMPARE(preview.value("movingIds").toList().size(), 1);
        QCOMPARE(preview.value("clips").toList().first().toMap().value("inUs"), 2000000);
        project["assets"] = assets;
        QCOMPARE(SourcePlacement::finish(project, asset, source, 2000000, {}, target), QString());
        QCOMPARE(project.value("clips").toList().size(), 2);
        QCOMPARE(project.value("avLinks").toList().size(), 1);
        QVERIFY(session.commitEdit(project));
        QVERIFY(session.restoreHistory(false));
        QVERIFY(session.currentProject().value("clips").toList().isEmpty());
        QVERIFY(session.currentProject().value("assets").toList().isEmpty());
        QVERIFY(session.restoreHistory(true));
        QCOMPARE(session.currentProject().value("avLinks"), project.value("avLinks"));
    }
    /** Uses ordinary overwrite on an existing lane and rejects locked, changed and incompatible targets. */
    void overwritePhoto()
    {
        auto project = ProjectFixtures::mediaManifest().toVariantMap();
        const auto asset = project.value("assets").toList().first().toMap();
        const QVariantMap lane{{"id", "v"}, {"kind", "video"}};
        const QVariantMap clip{{"id", "clip"}, {"assetId", asset.value("id")}, {"trackId", "v"},
            {"streamIndex", 0}, {"sourceInUs", 0}, {"inUs", 0}, {"outUs", 8000000}};
        project["tracks"] = QVariantList{lane};
        project["clips"] = QVariantList{clip};
        const SourcePlacement::Drop target{project, "v", {}};
        const QVariantMap source{{"type", "photo"}, {"provider", "pinterest"}, {"sourceId", "4"}};
        const auto preview = SourcePlacement::previewDrop(project, source, 1000000, "v", {});
        QCOMPARE(preview.value("clips").toList().size(), 3);
        QVERIFY(SourcePlacement::previewDrop(project, source, 0, "v", "videoBelow").isEmpty());
        QVERIFY(SourcePlacement::previewDrop(project, source, 0, {}, "audioBelow").isEmpty());
        auto photo = asset;
        photo["id"] = "photo";
        photo["stillImage"] = true;
        photo["streams"] = QVariantList{QVariantMap{{"index", 0}, {"kind", "video"}, {"durationUs", 5000000}}};
        project["assets"] = QVariantList{asset, photo};
        auto changed = project;
        changed["clips"] = QVariantList{};
        QVERIFY(!SourcePlacement::finish(changed, photo, source, 1000000, {}, target).isEmpty());
        auto locked = lane;
        locked["locked"] = true;
        changed["tracks"] = QVariantList{locked};
        QVERIFY(SourcePlacement::previewDrop(changed, source, 0, "v", {}).isEmpty());
        QVERIFY(!SourcePlacement::finish(changed, photo, source, 1000000, {}, target).isEmpty());
        QCOMPARE(SourcePlacement::finish(project, photo, source, 1000000, {}, target), QString());
        const auto clips = project.value("clips").toList();
        QCOMPARE(clips.size(), 3);
        QCOMPARE(clips.last().toMap().value("outUs"), 6000000);
        QCOMPARE(clips.last().toMap().value("trackId"), "v");
        QVERIFY(project.value("avLinks").toList().isEmpty());
    }
    /** Clears transient thumbnails on cancellation or project switch, preserving both projects. */
    void pendingTransfer()
    {
        QTemporaryDir directory;
        ProjectStore store(directory.path());
        MediaAcquisition media(store, nullptr);
        QVERIFY(store.createProject("First", "captionVideo", "portrait", "notSet"));
        const auto projectId = store.currentProject().value("id").toString();
        const QVariantMap source{{"type", "photo"}, {"sourceId", "p"}, {"provider", "pixabay"},
            {"thumbnail", "https://example.invalid/x.png"}, {"url", "https://example.invalid/x.png"}};
        media.acquireForDrop(source, 6000000, {}, "videoAbove");
        QCOMPARE(media.pendingVisual(), source);
        media.cancel();
        QVERIFY(media.pendingVisual().isEmpty());
        media.acquire(source);
        QCOMPARE(media.pendingVisual(), source);
        QVERIFY(store.createProject("Second", "captionVideo", "portrait", "notSet"));
        QVERIFY(!media.busy());
        QVERIFY(media.pendingVisual().isEmpty());
        QVERIFY(store.openProject(projectId));
        QVERIFY(store.currentProject().value("assets").toList().isEmpty());
    }
};

QTEST_GUILESS_MAIN(VisualDropTest)
#include "VisualDropTest.moc"
