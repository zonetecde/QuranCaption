#include "ProjectStore.h"

#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QTemporaryDir>
#include <QtTest>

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
