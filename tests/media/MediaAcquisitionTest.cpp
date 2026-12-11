#include "app/UserSettings.h"
#include "fixtures/ProjectFixtures.h"
#include "media/sources/MediaAcquisition.h"
#include "media/sources/SourcePlacement.h"
#include "project/session/EditSession.h"
#include <QTest>
#include <QSignalSpy>

class MediaAcquisitionTest : public QObject
{
    Q_OBJECT
private slots:
    /** Reopening projects restores only their own explicitly chosen stock filters. */
    void filtersFollowTheProject()
    {
        QTemporaryDir directory;
        ProjectStore projects(directory.path());
        MediaAcquisition media(projects, nullptr);
        QVERIFY(projects.createProject("Portrait", "recitation", "portrait", "notSet"));
        const auto firstId = projects.currentProject().value("id").toString();
        QSignalSpy contentChanges(&projects, &ProjectStore::projectContentChanged);
        QVERIFY(!projects.currentProject().contains("mediaFilters"));
        QVERIFY(media.setFilter("orientation", "all"));
        QVERIFY(media.setFilter("resolution", 1080));
        QCOMPARE(contentChanges.count(), 0);
        QVERIFY(!media.setFilter("resolution", 1));
        QVERIFY(!media.setFilter("orientation", "diagonal"));
        QVERIFY(projects.createProject("Landscape", "recitation", "landscape", "notSet"));
        QVERIFY(!projects.currentProject().contains("mediaFilters"));
        QVERIFY(media.setFilter("duration", "short"));
        projects.closeProject();
        ProjectStore reopened(directory.path());
        QVERIFY(reopened.openProject(firstId));
        const auto filters = reopened.currentProject().value("mediaFilters").toMap();
        QCOMPARE(filters.value("orientation"), "all");
        QCOMPARE(filters.value("resolution").toInt(), 1080);
        QVERIFY(!filters.contains("duration"));
        MediaAcquisition freshMedia(reopened, nullptr);
        QVERIFY(freshMedia.setFilter("reset", true));
        QVERIFY(!reopened.currentProject().contains("mediaFilters"));
        QVERIFY(reopened.undo());
        QCOMPARE(reopened.currentProject().value("mediaFilters").toMap(), filters);
    }

    /** Credentials are global, replaceable, and independent for the two providers. */
    void stockKeysPersist()
    {
        QTemporaryDir dir;
        const auto path = dir.filePath("preferences.json");
        UserSettings settings(path);
        QVERIFY(settings.saveMediaKey("Pexels", "test-one"));
        QVERIFY(settings.saveMediaKey("pixabay", "test-two"));
        QVERIFY(!settings.saveMediaKey("pinterest", "test-three"));
        UserSettings reopened(path);
        QCOMPARE(reopened.mediaKey("pexels"), "test-one");
        QVERIFY(reopened.saveMediaKey("pexels", ""));
        UserSettings cleared(path);
        QVERIFY(!cleared.hasMediaKey("pexels"));
        QCOMPARE(cleared.mediaKey("pixabay"), "test-two");
    }

    /** Allows encoder padding at the last cue, but rejects a recording with materially different timings. */
    void recordingTailTolerance()
    {
        QTemporaryDir directory;
        EditSession session(directory.path());
        QVERIFY(session.createProject("Timing", "recitation", "portrait", "notSet"));
        const auto assets = ProjectFixtures::mediaManifest().value("assets").toArray().toVariantList();
        const auto asset = assets.first().toMap();
        for (const int overrunUs : {23000, 300000}) {
            auto project = session.currentProject();
            project["assets"] = assets;
            const QVariantMap cue{{"formulaId", "istiadha"}, {"inUs", 0}, {"outUs", 8000000 + overrunUs}};
            const QVariantMap source{{"cues", QVariantList{cue}}};
            const auto error = SourcePlacement::finish(project, asset, source, 2000000, {});
            QCOMPARE(error.isEmpty(), overrunUs == 23000);
            if (error.isEmpty()) {
                QVERIFY(session.commitEdit(project));
                QCOMPARE(project.value("clips").toList().last().toMap().value("outUs"), 10000000);
                QVERIFY(session.restoreHistory(false));
            }
        }
    }

    /** Audio-only imports create a single occurrence at the requested timeline position. */
    void audioOnlyAtStartOrCursor()
    {
        QTemporaryDir directory;
        EditSession session(directory.path());
        QVERIFY(session.createProject("Audio only", "captionVideo", "portrait", "notSet"));
        const auto assets = ProjectFixtures::mediaManifest().value("assets").toArray().toVariantList();
        for (const qint64 atUs : {0, 2500000}) {
            auto project = session.currentProject();
            project["assets"] = assets;
            QCOMPARE(SourcePlacement::finish(project, assets.first().toMap(), {}, atUs, {}), QString());
            QVERIFY(session.commitEdit(project));
            const auto clips = project.value("clips").toList();
            QCOMPARE(clips.size(), 1);
            QCOMPARE(clips.first().toMap().value("inUs").toLongLong(), atUs);
            QVERIFY(session.restoreHistory(false));
        }
    }

    /** An approved excerpt, its asset and its bound Qur'an cue form one history entry. */
    void placeAtCapturedPlayhead()
    {
        QTemporaryDir directory;
        EditSession session(directory.path());
        QVERIFY(session.createProject("Timed", "recitation", "portrait", "notSet"));
        const auto before = session.currentProject();
        auto project = before;
        const auto assets = ProjectFixtures::mediaManifest().value("assets").toArray().toVariantList();
        const auto asset = assets.first().toMap();
        project["assets"] = assets;
        const QVariantMap source{{"provider", "Listen2Quran"}, {"author", "Fixture"}, {"sourceId", "example/1"},
            {"sourceInUs", 125000}, {"durationUs", 500000},
            {"cues", QVariantList{QVariantMap{{"formulaId", "istiadha"}, {"inUs", 0}, {"outUs", 450000}}}}};
        QCOMPARE(SourcePlacement::finish(project, asset, source, 2000000, {}), QString());
        QVERIFY(session.commitEdit(project));
        const auto clips = project.value("clips").toList();
        QCOMPARE(clips.size(), 2);
        QCOMPARE(clips[0].toMap().value("sourceInUs"), 125000);
        QCOMPARE(clips[0].toMap().value("outUs"), 2500000);
        QCOMPARE(clips[1].toMap().value("inUs"), 2000000);
        QCOMPARE(clips[1].toMap().value("outUs"), 2450000);
        QCOMPARE(clips[1].toMap().value("audioClipId"), clips[0].toMap().value("id"));
        QCOMPARE(project.value("assets").toList()[0].toMap().value("source").toMap().value("provider"), "Listen2Quran");
        QVERIFY(session.restoreHistory(false));
        QCOMPARE(session.currentProject().value("assets"), before.value("assets"));
        QCOMPARE(session.currentProject().value("clips"), before.value("clips"));
    }
};
QTEST_GUILESS_MAIN(MediaAcquisitionTest)
#include "MediaAcquisitionTest.moc"
