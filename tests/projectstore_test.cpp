#include "ProjectStore.h"

#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QTemporaryDir>
#include <QtTest>

#include <algorithm>

namespace {

const QString fixtureId = QStringLiteral("00000000-0000-4000-8000-000000000200");
const QString assetId = QStringLiteral("00000000-0000-4000-8000-000000000201");

/** Supplies the original minimal v1 example, without optional creation fields. */
QJsonObject minimalManifest()
{
    return {
        {"schemaVersion", 1}, {"id", fixtureId}, {"revision", 0}, {"title", "Existing project"},
        {"initialWorkflow", "captionVideo"},
        {"canvas", QJsonObject{{"width", 720}, {"height", 1280}, {"fpsNum", 30}, {"fpsDen", 1}}},
        {"assets", QJsonArray{}}, {"tracks", QJsonArray{}}, {"clips", QJsonArray{}},
    };
}

/** Supplies one imported MP4 with independent video and audio streams. */
QJsonObject mediaManifest()
{
    auto fixture = minimalManifest();
    const QJsonArray streams{
        QJsonObject{{"index", 0}, {"kind", "video"}, {"durationUs", 8000000}},
        QJsonObject{{"index", 1}, {"kind", "audio"}, {"durationUs", 8000000}},
    };
    fixture["assets"] = QJsonArray{QJsonObject{
        {"id", assetId}, {"path", "assets/" + assetId + ".mp4"},
        {"sha256", QString(64, 'a')}, {"streams", streams},
    }};
    return fixture;
}

/** Places a fixture alongside an orphaned temporary file to simulate an interruption. */
QString writeManifest(const QTemporaryDir &directory, const QByteArray &contents)
{
    QDir projects(directory.path());
    if (!projects.mkdir(fixtureId))
        return {};
    QFile pending(projects.filePath(fixtureId + "/project.pending"));
    if (!pending.open(QIODevice::WriteOnly) || pending.write("{") != 1)
        return {};

    QFile manifest(projects.filePath(fixtureId + "/project.json"));
    if (!manifest.open(QIODevice::WriteOnly) || manifest.write(contents) != contents.size())
        return {};
    return manifest.fileName();
}

}

class ProjectStoreTest : public QObject
{
    Q_OBJECT

private slots:
    /** Covers each orientation and both creation workflows. */
    void createsAndReopens_data()
    {
        QTest::addColumn<QString>("workflow");
        QTest::addColumn<QString>("orientation");
        QTest::addColumn<int>("width");
        QTest::addColumn<int>("height");
        QTest::newRow("recitation-portrait") << QString("recitation") << QString("portrait") << 1080 << 1920;
        QTest::newRow("caption-landscape") << QString("captionVideo") << QString("landscape") << 1920 << 1080;
        QTest::newRow("caption-square") << QString("captionVideo") << QString("square") << 1080 << 1080;
    }

    /** Verifies UUID isolation, the stored v1 fields and the result of restarting the store. */
    void createsAndReopens()
    {
        QFETCH(QString, workflow);
        QFETCH(QString, orientation);
        QFETCH(int, width);
        QFETCH(int, height);
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        const QString path = directory.filePath("projects");
        const QString title = QStringLiteral("R\u00e9citation \u0623\u0648\u0644\u0649");

        ProjectStore store(path);
        QVERIFY2(store.createProject(title, workflow, orientation, "toReview"),
                 qPrintable(store.errorMessage()));
        const QVariantMap created = store.currentProject();
        const QString id = created.value("id").toString();
        QVERIFY(!id.isEmpty());
        QVERIFY(store.createProject(title, workflow, orientation, "toReview"));
        QCOMPARE(store.projects().size(), 2);
        QVERIFY(store.currentProject().value("id").toString() != id);
        store.closeProject();
        QVERIFY(store.currentProject().isEmpty());

        QFile file(QDir(path).filePath(id + "/project.json"));
        QVERIFY(file.open(QIODevice::ReadOnly));
        const auto manifest = QJsonDocument::fromJson(file.readAll()).object();
        QCOMPARE(manifest.value("schemaVersion").toInt(), 1);
        QCOMPARE(manifest.value("revision").toInt(-1), 0);
        QCOMPARE(manifest.value("id").toString(), id);
        QCOMPARE(manifest.value("title").toString(), title);
        QCOMPARE(manifest.value("initialWorkflow").toString(), workflow);
        QVERIFY(!manifest.contains("presetId"));
        QCOMPARE(manifest.value("projectStatus").toString(), QString("toReview"));
        const auto canvas = manifest.value("canvas").toObject();
        QCOMPARE(canvas.value("width").toInt(), width);
        QCOMPARE(canvas.value("height").toInt(), height);
        QCOMPARE(canvas.value("fpsNum").toInt(), 30);
        QCOMPARE(canvas.value("fpsDen").toInt(), 1);
        for (const QString &field : {QString("assets"), QString("tracks"), QString("clips")}) {
            QVERIFY(manifest.value(field).isArray());
            QVERIFY(manifest.value(field).toArray().isEmpty());
        }

        ProjectStore restarted(path);
        QCOMPARE(restarted.projects().size(), 2);
        QVERIFY(restarted.currentProject().isEmpty());
        QVERIFY2(restarted.openProject(id), qPrintable(restarted.errorMessage()));
        QCOMPARE(restarted.currentProject(), created);
    }

    /** Reopens the documented minimal v1 file even when a temporary file remains. */
    void opensOriginalMinimalManifest()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(minimalManifest()).toJson()).isEmpty());

        ProjectStore store(directory.path());
        QCOMPARE(store.projects().size(), 1);
        QVERIFY2(store.openProject(fixtureId), qPrintable(store.errorMessage()));
        const QVariantMap project = store.currentProject();
        QVERIFY(!project.contains("presetId"));
        QCOMPARE(project.value("projectStatus").toString(), QString("notSet"));
        QCOMPARE(project.value("canvas").toMap().value("width").toInt(), 720);
    }

    /** Opens the imported bin of a project before the asset is placed on its timeline. */
    void opensImportedMedia()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());

        ProjectStore store(directory.path());
        QVERIFY2(store.openProject(fixtureId), qPrintable(store.errorMessage()));
        QCOMPARE(store.currentProject().value("assets").toList().size(), 1);
        QVERIFY(store.currentProject().value("clips").toList().isEmpty());
    }

    /** Keeps two overlapping pairs selectable and makes linked and independent edits durable. */
    void editsOverlappingMedia()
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

    /** Overwrites the start of a destination clip instead of redirecting the moved clip. */
    void overwritesDestinationTrack()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 4000000));
        QVERIFY(store.insertAsset(assetId, 2000000));
        const auto initial = store.currentProject().value("clips").toList();
        const auto track = initial[0].toMap().value("trackId");
        const QString moving = initial[2].toMap().value("id").toString();
        QVERIFY(store.unlinkClip(moving));

        QVERIFY(store.moveClip(moving, 1000000, track.toString()));
        const auto clips = store.currentProject().value("clips").toList();
        QCOMPARE(clips.size(), 4);
        QCOMPARE(clips[0].toMap().value("inUs").toLongLong(), 9000000);
        QCOMPARE(clips[0].toMap().value("sourceInUs").toLongLong(), 5000000);
        QCOMPARE(clips[2].toMap().value("inUs").toLongLong(), 1000000);
        QCOMPARE(clips[2].toMap().value("trackId"), track);
        QCOMPARE(clips[1], initial[1]);
        QCOMPARE(clips[3], initial[3]);
        QCOMPARE(store.currentProject().value("avLinks").toList().size(), 1);
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips").toList(), initial);
    }

    /** Keeps adjacent clips intact and removes orphaned links after a full vertical overwrite. */
    void overwritesOnlyOccupiedRanges()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        QVERIFY(store.insertAsset(assetId, 0));
        const auto initial = store.currentProject().value("clips").toList();
        const QVariantMap sourceVideo = initial[0].toMap();
        const QVariantMap sourceAudio = initial[1].toMap();
        const QString movingVideo = initial[2].toMap().value("id").toString();
        const auto movingAudio = initial[3];
        const QString destination = sourceVideo.value("trackId").toString();

        QVERIFY(store.previewMove(movingVideo, 0, sourceAudio.value("trackId").toString()).isEmpty());
        const auto adjacent = store.previewMove(movingVideo, 8000000, destination);
        QCOMPARE(adjacent.size(), 4);
        QCOMPARE(adjacent[0], initial[0]);
        QCOMPARE(adjacent[1], initial[1]);

        QVERIFY(store.moveClip(movingVideo, 0, destination));
        const auto clips = store.currentProject().value("clips").toList();
        QCOMPARE(clips.size(), 3);
        QCOMPARE(clips[0].toMap(), sourceAudio);
        QCOMPARE(clips[1].toMap().value("trackId").toString(), destination);
        QCOMPARE(clips[2], movingAudio);
        const auto links = store.currentProject().value("avLinks").toList();
        QCOMPARE(links.size(), 1);
        QCOMPARE(links[0].toMap().value("videoClipId").toString(), movingVideo);
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips").toList(), initial);
    }


    /** Shares preview and commit, including stable split IDs and both surviving A/V links. */
    void previewsAndOverwritesLinkedTracks()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        const QString manifestPath = writeManifest(directory, QJsonDocument(mediaManifest()).toJson());
        QVERIFY(!manifestPath.isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        QVERIFY(store.insertAsset(assetId, 9000000));
        const auto initial = store.currentProject().value("clips").toList();
        const QString moving = initial[2].toMap().value("id").toString();
        QVERIFY(store.trimClip(moving, false, 12000000));
        const auto before = store.currentProject();
        QSignalSpy changes(&store, &ProjectStore::currentProjectChanged);

        const auto preview = store.previewMove(moving, 2000000, {});
        QCOMPARE(preview.size(), 6);
        QCOMPARE(preview[0].toMap().value("outUs").toLongLong(), 2000000);
        QCOMPARE(preview[1].toMap().value("inUs").toLongLong(), 5000000);
        QCOMPARE(preview[1].toMap().value("sourceInUs").toLongLong(), 5000000);
        QCOMPARE(preview[3].toMap().value("inUs").toLongLong(), 5000000);
        QCOMPARE(preview[4].toMap().value("inUs").toLongLong(), 2000000);
        QCOMPARE(preview[5].toMap().value("inUs").toLongLong(), 2000000);

        const auto nextPreview = store.previewMove(moving, 2500000, {});
        QCOMPARE(nextPreview[1].toMap().value("id"), preview[1].toMap().value("id"));
        QCOMPARE(nextPreview[3].toMap().value("id"), preview[3].toMap().value("id"));
        QCOMPARE(changes.size(), 0);
        QCOMPARE(store.currentProject(), before);
        QVERIFY(store.moveClip(moving, 2000000));
        QCOMPARE(store.currentProject().value("clips").toList(), preview);
        const auto links = store.currentProject().value("avLinks").toList();
        QCOMPARE(links.size(), 3);
        QVERIFY(std::any_of(links.cbegin(), links.cend(), [&](const QVariant &entry) {
            const auto link = entry.toMap();
            return link.value("videoClipId") == preview[1].toMap().value("id")
                && link.value("audioClipId") == preview[3].toMap().value("id");
        }));
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips"), before.value("clips"));
        QCOMPARE(store.currentProject().value("avLinks"), before.value("avLinks"));
    }

    /** Previews a bin drop on the targeted video track without overwriting its audio companion. */
    void previewsTargetedBinDrop()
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

    /** Places the new lane on the indicated side and leaves linked companion lanes unchanged. */
    void previewsNewTrackDrop()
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
    }


    /** Persists unique, trimmed track names while keeping numbered defaults stable. */
    void namesTimelineTracks()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        QVERIFY(store.insertAsset(assetId, 0));
        auto tracks = store.currentProject().value("tracks").toList();
        const QString firstVideo = tracks[0].toMap().value("id").toString();
        const QString secondVideo = tracks[2].toMap().value("id").toString();
        const auto firstName = store.trackName(firstVideo);
        const auto secondName = store.trackName(secondVideo);
        QVERIFY(!firstName.isEmpty());
        QVERIFY(!secondName.isEmpty());
        QVERIFY(firstName != secondName);
        QVERIFY(store.renameTrack(firstVideo, "  Camera  "));
        QVERIFY(!store.renameTrack(secondVideo, "camera"));
        QVERIFY(!store.renameTrack(secondVideo, "  "));
        QVERIFY(store.addTrack("video"));
        tracks = store.currentProject().value("tracks").toList();
        QCOMPARE(tracks.size(), 5);
        QCOMPARE(tracks[0].toMap().value("name").toString(), QString("Camera"));
        QCOMPARE(store.trackName(secondVideo), secondName);
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("tracks").toList().size(), 4);
        ProjectStore restarted(directory.path());
        QVERIFY(restarted.openProject(fixtureId));
        QCOMPARE(restarted.currentProject().value("tracks").toList()[0].toMap().value("name").toString(),
                 QString("Camera"));
    }


    /** Reports the reachable edges and applies the same limits to clips with staggered starts. */
    void reportsLinkedTrimBounds()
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

    /** Removes the selected entity or its linked pair and restores it with one undo. */
    void deletesSelectedClips()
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

    /** Reorders relative to tracks of the same kind and removes only a deleted track's clips. */
    void changesTrackOrderAndDeletesOnlyThatTrack()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        QVERIFY(store.addTrack("video"));
        QVERIFY(store.addTrack("audio"));
        const auto initial = store.currentProject();
        const auto tracks = initial.value("tracks").toList();
        const auto clips = initial.value("clips").toList();
        const QString video = tracks[0].toMap().value("id").toString();
        const QString audio = tracks[1].toMap().value("id").toString();
        QVERIFY(store.moveTrack(video, -1));
        QCOMPARE(store.currentProject().value("tracks").toList(), (QVariantList{tracks[2], tracks[1], tracks[0], tracks[3]}));
        QVERIFY(store.moveTrack(audio, 1));
        QCOMPARE(store.currentProject().value("tracks").toList(), (QVariantList{tracks[2], tracks[3], tracks[0], tracks[1]}));
        QVERIFY(store.removeTrack(video));
        QCOMPARE(store.currentProject().value("tracks").toList(), (QVariantList{tracks[2], tracks[3], tracks[1]}));
        QCOMPARE(store.currentProject().value("clips").toList(), QVariantList{clips[1]});
        QVERIFY(store.currentProject().value("avLinks").toList().isEmpty());
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
        QCOMPARE(store.currentProject().value("avLinks"), initial.value("avLinks"));
    }

    /** Recovers the unused video after an overwrite with a longer, fully used linked audio clip. */
    void extendsASeparatelyCutRightEdge()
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

    /** Links different occurrences explicitly and deletes the whole linked group in one edit. */
    void togglesManualClipGroups()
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

    /** Applies a shared trim delta and deletes an unlinked selection as one operation. */
    void trimsAndDeletesMultipleClips()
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

    /** Moves two selected clips together while preserving the gap in the occupied destination. */
    void movesSelectionWithoutOverwritingItsGap()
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

    /** Opens an earlier V4 project and ignores its former preset without rewriting it. */
    void ignoresLegacyProjectPreset()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        auto legacy = minimalManifest();
        legacy["presetId"] = "khutba";
        legacy["projectStatus"] = "toReview";
        const QByteArray contents = QJsonDocument(legacy).toJson();
        const QString path = writeManifest(directory, contents);
        QVERIFY(!path.isEmpty());

        ProjectStore store(directory.path());
        QCOMPARE(store.projects().size(), 1);
        QVERIFY(store.openProject(fixtureId));
        const QVariantMap project = store.currentProject();
        QVERIFY(!project.contains("presetId"));
        QCOMPARE(project.value("initialWorkflow").toString(), QString("captionVideo"));
        QCOMPARE(project.value("projectStatus").toString(), QString("toReview"));
        QCOMPARE(project.value("canvas").toMap().value("width").toInt(), 720);
        QFile file(path);
        QVERIFY(file.open(QIODevice::ReadOnly));
        QCOMPARE(file.readAll(), contents);
    }

    /** Supplies corrupt, incompatible and mismatched project manifests. */
    void rejectsInvalidManifests_data()
    {
        QTest::addColumn<QByteArray>("contents");
        QTest::newRow("corrupt-json") << QByteArray("{");
        auto fixture = minimalManifest();
        fixture["schemaVersion"] = 2;
        QTest::newRow("unknown-version") << QJsonDocument(fixture).toJson();
        fixture["schemaVersion"] = 1;
        fixture["tracks"] = QJsonArray{QJsonObject{{"kind", "audio"}}};
        QTest::newRow("unsupported-track-data") << QJsonDocument(fixture).toJson();
        fixture["tracks"] = QJsonArray{};
        auto escaping = mediaManifest();
        auto asset = escaping.value("assets").toArray().first().toObject();
        asset["path"] = "assets/../../other.mp4";
        escaping["assets"] = QJsonArray{asset};
        QTest::newRow("media-outside-project") << QJsonDocument(escaping).toJson();
        fixture["id"] = "00000000-0000-4000-8000-000000000201";
        QTest::newRow("uuid-does-not-match-directory") << QJsonDocument(fixture).toJson();
        fixture["id"] = fixtureId;
        fixture["canvas"] = QJsonObject{{"width", 720.5}, {"height", 1280}, {"fpsNum", 30}, {"fpsDen", 1}};
        QTest::newRow("fractional-canvas-width") << QJsonDocument(fixture).toJson();
    }

    /** Ensures rejected content stays out of the library and remains intact on disk. */
    void rejectsInvalidManifests()
    {
        QFETCH(QByteArray, contents);
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        const QString path = writeManifest(directory, contents);
        QVERIFY(!path.isEmpty());

        ProjectStore store(directory.path());
        QVERIFY(store.projects().isEmpty());
        QVERIFY(!store.openProject(fixtureId));
        QVERIFY(!store.errorMessage().isEmpty());
        QVERIFY(store.currentProject().isEmpty());
        QFile file(path);
        QVERIFY(file.open(QIODevice::ReadOnly));
        QCOMPARE(file.readAll(), contents);
    }

    /** Checks that rejected creation inputs never write a project or replace the active selection. */
    void rejectsInvalidCreation()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        ProjectStore store(directory.path());
        const QDir projects(directory.path());
        QVERIFY(!store.createProject(" \t", "recitation", "portrait", "notSet"));
        QVERIFY(!store.createProject("Project", "khutba", "portrait", "notSet"));
        QVERIFY(!store.createProject("Project", "recitation", "unknown", "notSet"));
        QVERIFY(!store.createProject("Project", "recitation", "portrait", "unknown"));
        QVERIFY(projects.entryList(QDir::Dirs | QDir::NoDotAndDotDot).isEmpty());
        QVERIFY(!store.errorMessage().isEmpty());

        QVERIFY(store.createProject("Project", "recitation", "portrait", "notSet"));
        QVERIFY(store.errorMessage().isEmpty());
        const QVariantMap project = store.currentProject();
        QVERIFY(!store.openProject("../project"));
        QCOMPARE(store.currentProject(), project);
    }
};

QTEST_APPLESS_MAIN(ProjectStoreTest)

#include "projectstore_test.moc"
