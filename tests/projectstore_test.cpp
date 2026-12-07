#include "project/ProjectStore.h"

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

/** Calls the public editor command through the same Qt interface as QML. */
QString saveSubtitle(ProjectStore &store, const QString &id, const QString &text, qint64 in, qint64 out)
{
    QString savedId;
    QMetaObject::invokeMethod(&store, "saveSubtitle", Q_RETURN_ARG(QString, savedId),
                              Q_ARG(QString, id), Q_ARG(QString, text), Q_ARG(qint64, in), Q_ARG(qint64, out));
    return savedId;
}

}

class ProjectStoreTest : public QObject
{
    Q_OBJECT

private slots:
    /** Adds a free-text subtitle to an older project, edits it and persists the revision. */
    void savesAndReopensFreeTextSubtitle()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        const auto initial = store.currentProject();
        const QString first = QStringLiteral("Bonjor \u0627\u0644\u0633\u0644\u0627\u0645");
        const QString corrected = QStringLiteral("Bonjour \u0627\u0644\u0633\u0644\u0627\u0645");
        const QString id = saveSubtitle(store, {}, first, 1000000, 6000000);
        QVERIFY2(!id.isEmpty(), qPrintable(store.errorMessage()));
        const auto created = store.currentProject();
        const auto track = created.value("tracks").toList().last().toMap();
        const auto clip = created.value("clips").toList().last().toMap();
        QCOMPARE(track.value("kind").toString(), QStringLiteral("subtitle"));
        QCOMPARE(clip.value("trackId"), track.value("id"));
        QCOMPARE(clip.value("id").toString(), id);
        QCOMPARE(clip.value("inUs").toLongLong(), 1000000);
        QCOMPARE(clip.value("outUs").toLongLong(), 6000000);
        QVERIFY(!clip.contains("assetId") && !clip.contains("sourceInUs"));
        const QVariantMap expected{{"kind", "freeText"}, {"text", first}, {"language", "und"}};
        QCOMPARE(clip.value("content").toMap(), expected);
        QCOMPARE(created.value("avLinks"), initial.value("avLinks"));
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
        QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
        QVERIFY(store.redo());
        QCOMPARE(saveSubtitle(store, id, corrected, 1000000, 6000000), id);
        const auto revised = store.currentProject();
        QCOMPARE(saveSubtitle(store, id, corrected, 1000000, 6000000), id);
        QCOMPARE(store.currentProject().value("revision"), revised.value("revision"));
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips"), created.value("clips"));
        QVERIFY(store.redo());

        ProjectStore reopened(directory.path());
        QVERIFY(reopened.openProject(fixtureId));
        const auto reopenedClips = reopened.currentProject().value("clips").toList();
        QCOMPARE(reopenedClips.last().toMap().value("content").toMap().value("text").toString(), corrected);
        QCOMPARE(reopenedClips.last().toMap().value("id").toString(), id);
        QVERIFY(reopened.removeTrack(track.value("id").toString()));
        QCOMPARE(reopened.currentProject().value("clips"), initial.value("clips"));
        QVERIFY(reopened.undo());
        QCOMPARE(reopened.currentProject().value("clips").toList(), reopenedClips);
    }

    /** Rejects invalid edits atomically and clamps a trim to its neighbouring subtitle. */
    void editsSubtitleEdgesWithoutSourceOffsets()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        const auto picture = store.currentProject().value("clips").toList().first().toMap();
        const QString id = saveSubtitle(store, {}, QStringLiteral("First"), 1000000, 2000000);
        QVERIFY(!id.isEmpty());
        const QString second = saveSubtitle(store, {}, QStringLiteral("Second"), 3000000, 4000000);
        QVERIFY(!second.isEmpty());
        const auto before = store.currentProject();
        const QString track = before.value("clips").toList().last().toMap().value("trackId").toString();
        QVERIFY(saveSubtitle(store, id, QStringLiteral(" "), 1000000, 2000000).isEmpty());
        QVERIFY(saveSubtitle(store, id, QStringLiteral("First"), 3000000, 3500000).isEmpty());
        QVERIFY(saveSubtitle(store, id, QStringLiteral("First"), -1, 1500000).isEmpty());
        QVERIFY(saveSubtitle(store, id, QStringLiteral("First"), 1500000, 1500000).isEmpty());
        QVERIFY(saveSubtitle(store, picture.value("id").toString(), QStringLiteral("First"), 1, 2).isEmpty());
        QVERIFY(!store.moveClip(id, 500000, picture.value("trackId").toString()));
        QVERIFY(store.clipLinkAction({id, picture.value("id")}).isEmpty());
        QVERIFY(!store.toggleClipLink({id, second}));
        QCOMPARE(store.currentProject(), before);

        QCOMPARE(store.trimBounds(id, false).value("maxUs").toLongLong(), 3000000);
        QCOMPARE(store.trimBounds(second, true).value("minUs").toLongLong(), 2000000);
        QVERIFY(store.dropOnTimeline(id, false, 1500000, track, {}));
        QVERIFY(store.trimClip(id, true, 500000));
        QVERIFY(store.trimClip(id, false, 3500000));
        const auto finalClips = store.currentProject().value("clips").toList();
        const auto finalClip = finalClips[finalClips.size() - 2].toMap();
        QCOMPARE(finalClip.value("id").toString(), id);
        QCOMPARE(finalClip.value("inUs").toLongLong(), 500000);
        QCOMPARE(finalClip.value("outUs").toLongLong(), 3000000);
        QCOMPARE(finalClip.value("trackId").toString(), track);
        QCOMPARE(finalClip.value("content").toMap().value("text").toString(), QStringLiteral("First"));
        QVERIFY(!finalClip.contains("sourceInUs"));
        QVERIFY(store.removeClip(second));
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips").toList(), finalClips);
    }

    /** Covers both answers to the one-time offer for a mismatched first video. */
    void offersFirstVideoFormat_data()
    {
        QTest::addColumn<bool>("match");
        QTest::newRow("keep-project") << false;
        QTest::newRow("match-source") << true;
    }

    /** Offers only after placement and keeps the answer when the project is reopened. */
    void offersFirstVideoFormat()
    {
        QFETCH(bool, match);
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        const QJsonObject format{{"width", 1280}, {"height", 720}, {"fpsNum", 30000}, {"fpsDen", 1001}};
        auto fixture = mediaManifest();
        auto assets = fixture["assets"].toArray();
        auto asset = assets.at(0).toObject();
        auto streams = asset["streams"].toArray();
        auto stream = streams.at(0).toObject();
        stream["canvas"] = format;
        streams.replace(0, stream);
        asset["streams"] = streams;
        assets.replace(0, asset);
        fixture["assets"] = assets;
        QVERIFY(!writeManifest(directory, QJsonDocument(fixture).toJson()).isEmpty());

        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.property("canvasOffer").toMap().isEmpty());
        const auto initial = store.currentProject().value("canvas");
        QVERIFY(store.insertAsset(assetId, 0));
        QCOMPARE(store.property("canvasOffer").toMap(), format.toVariantMap());
        bool answered = false;
        QVERIFY(QMetaObject::invokeMethod(&store, "answerCanvasOffer", Q_RETURN_ARG(bool, answered), Q_ARG(bool, match)));
        QVERIFY(answered);
        QCOMPARE(store.currentProject().value("canvas").toMap(), match ? format.toVariantMap() : initial.toMap());
        QVERIFY(store.property("canvasOffer").toMap().isEmpty());

        ProjectStore reopened(directory.path());
        QVERIFY(reopened.openProject(fixtureId));
        QCOMPARE(reopened.currentProject().value("canvas"), store.currentProject().value("canvas"));
        QVERIFY(reopened.property("canvasOffer").toMap().isEmpty());

        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("canvas"), initial);
        QVERIFY(store.property("canvasOffer").toMap().isEmpty());
        QVERIFY(store.redo());
        QVERIFY(store.property("canvasOffer").toMap().isEmpty());
    }

    /** Round-trips an offline verse reference and an unnumbered formula beside free text. */
    void savesOfflineVerseAndFormula()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        ProjectStore store(directory.path());
        QVERIFY(store.createProject("Offline recitation", "recitation", "landscape", "notSet"));
        const QString projectId = store.currentProject().value("id").toString();
        QVariantMap verse;
        QVERIFY(QMetaObject::invokeMethod(&store, "quranVerse", Q_RETURN_ARG(QVariantMap, verse),
                                          Q_ARG(int, 1), Q_ARG(int, 1)));
        QCOMPARE(verse.value("ayahCount").toInt(), 7);
        QVERIFY(verse.value("wordCount").toInt() > 2);
        const QVariantMap formula{{"kind", "presetFormula"}, {"formulaId", "istiadha"}, {"formulaVersion", 1}};
        const QVariantMap fragment{{"kind", "quranFragment"}, {"reading", verse.value("reading")},
                                  {"corpusVersion", verse.value("corpusVersion")}, {"surah", 1}, {"ayah", 1},
                                  {"firstWord", 0}, {"lastWord", 1}};

        /** Runs the same content command as the subtitle inspector. */
        const auto save = [&store](const QString &id, const QVariantMap &content, qint64 in, qint64 out) {
            QString result;
            QMetaObject::invokeMethod(&store, "saveSubtitleContent", Q_RETURN_ARG(QString, result),
                                      Q_ARG(QString, id), Q_ARG(QVariantMap, content), Q_ARG(qint64, in), Q_ARG(qint64, out));
            return result;
        };
        QVERIFY(!save({}, formula, 0, 1000000).isEmpty());
        const QString cue = save({}, formula, 1000000, 3000000);
        QVERIFY(!cue.isEmpty());
        const auto original = store.currentProject().value("clips");
        QCOMPARE(save(cue, fragment, 1000000, 3000000), cue);
        const auto revised = store.currentProject().value("clips");
        QVariantMap invalid = fragment;
        invalid["lastWord"] = verse.value("wordCount");
        QVERIFY(save(cue, invalid, 1000000, 3000000).isEmpty());
        QCOMPARE(store.currentProject().value("clips"), revised);
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips"), original);
        QVERIFY(store.redo());
        store.closeProject();
        QVERIFY(store.openProject(projectId));
        const auto reopened = store.currentProject().value("clips").toList();
        QCOMPARE(reopened.first().toMap().value("content").toMap(), formula);
        QCOMPARE(reopened.last().toMap().value("content").toMap(), fragment);
        QString text;
        QVERIFY(QMetaObject::invokeMethod(&store, "subtitleText", Q_RETURN_ARG(QString, text),
                                          Q_ARG(QVariantMap, fragment)));
        QCOMPARE(text, verse.value("text").toString().section(' ', 0, 1));
    }

    /** Places recitation cues at the playhead and preserves the exact end of the preceding cue. */
    void authorsRecitationCuesAtPlayhead()
    {
        QTemporaryDir directory;
        ProjectStore store(directory.path());
        QVERIFY(store.createProject("Recitation", "recitation", "landscape", "notSet"));
        const QVariantMap formula{{"kind", "presetFormula"}, {"formulaId", "basmala"}, {"formulaVersion", 1}};
        QString id;
        QVERIFY(QMetaObject::invokeMethod(&store, "appendSubtitleContent", Q_RETURN_ARG(QString, id),
                                          Q_ARG(QVariantMap, formula), Q_ARG(qint64, 2300001), Q_ARG(qint64, -1)));
        QVERIFY(!id.isEmpty());
        QVERIFY(QMetaObject::invokeMethod(&store, "appendSubtitleContent", Q_RETURN_ARG(QString, id),
                                          Q_ARG(QVariantMap, formula), Q_ARG(qint64, 4500003), Q_ARG(qint64, -1)));
        QVERIFY(!id.isEmpty());
        const auto cues = store.currentProject().value("clips").toList();
        QCOMPARE(cues.first().toMap().value("inUs").toLongLong(), 0);
        QCOMPARE(cues.last().toMap().value("inUs").toLongLong(), 2300001);
        QCOMPARE(cues.last().toMap().value("outUs").toLongLong(), 4500003);
        QVERIFY(saveSubtitle(store, {}, "Manual text", 4500003, 5000000).isEmpty());
        QVERIFY(!store.importSubtitles({QVariantMap{{"text", "Imported text"}, {"inUs", 0}, {"outUs", 1}}}));
        QCOMPARE(store.currentProject().value("clips").toList(), cues);
        const QVariantMap silence{{"kind", "presetFormula"}, {"formulaId", "silence"}, {"formulaVersion", 1}};
        QVERIFY(!store.appendSubtitleContent(silence, 5500000, -1).isEmpty());
        QCOMPARE(store.subtitleAppendStart(), 5500000);
        QVERIFY(store.undo());
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips").toList().size(), 1);
    }

    /** Keeps Minbar blocks ordered and editable after reopening, and rejects broken references. */
    void roundTripsTranscriptBlocks()
    {
        QTemporaryDir directory;
        ProjectStore store(directory.path());
        QVERIFY(store.createProject("Caption", "captionVideo", "landscape", "notSet"));
        const QVariantMap verse = store.quranPickerVerse(1, 1);
        const QVariantMap fragment{{"kind", "quranFragment"}, {"reading", verse.value("reading")},
                                   {"corpusVersion", verse.value("corpusVersion")}, {"surah", 1},
                                   {"ayah", 1}, {"firstWord", 0}, {"lastWord", 0}};
        const QVariantMap transcript{{"kind", "structuredTranscript"}, {"blocks", QVariantList{
            QVariantMap{{"kind", "freeText"}, {"text", "Opening"}},
            QVariantMap{{"kind", "quotation"}, {"text", "Spoken"}},
            fragment,
            QVariantMap{{"kind", "freeText"}, {"text", "Closing"}}
        }}};
        const QString id = store.saveSubtitleContent({}, transcript, 0, 1000000);
        QVERIFY2(!id.isEmpty(), qPrintable(store.errorMessage()));
        const QString rendered = store.subtitleText(transcript);
        QVERIFY(rendered.startsWith("Opening"));
        QVERIFY(rendered.endsWith("Closing"));
        QVERIFY(rendered.indexOf("Spoken") < rendered.indexOf(store.subtitleText(fragment)));
        QVariantMap invalidFragment = fragment;
        invalidFragment["lastWord"] = 100;
        const QVariantMap broken{{"kind", "structuredTranscript"}, {"blocks", QVariantList{
            QVariantMap{{"kind", "freeText"}, {"text", "Visible"}}, invalidFragment}}};
        QVERIFY(store.saveSubtitleContent(id, broken, 0, 1000000).isEmpty());
        const QString projectId = store.currentProject().value("id").toString();
        store.closeProject();
        QVERIFY(store.openProject(projectId));
        const auto clip = store.currentProject().value("clips").toList().first().toMap();
        QCOMPARE(clip.value("content").toMap(), transcript);
    }

    /** Cuts a selected linked pair and a subtitle in one undoable operation. */
    void splitsLinkedMediaAndSubtitle()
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

    /** Keeps linked occurrences on a locked track intact through direct and indirect edits. */
    void protectsLockedTracks()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        const auto initial = store.currentProject();
        const auto clips = initial.value("clips").toList();
        const auto link = initial.value("avLinks").toList().first().toMap();
        const QString audio = link.value("audioClipId").toString();
        const QString video = link.value("videoClipId").toString();
        /** Finds the original track of an imported occurrence. */
        const auto track = [&clips](const QString &id) {
            for (const QVariant &entry : clips) {
                const auto clip = entry.toMap();
                if (clip.value("id").toString() == id)
                    return clip.value("trackId").toString();
            }
            return QString{};
        };
        const QString audioTrack = track(audio);
        const QString videoTrack = track(video);
        bool changed = false;
        QVERIFY(QMetaObject::invokeMethod(&store, "setTrackLocked", Q_RETURN_ARG(bool, changed),
                                          Q_ARG(QString, audioTrack), Q_ARG(bool, true)));
        QVERIFY(changed);
        const auto locked = store.currentProject();
        QVERIFY(store.trimBounds(video, false).isEmpty());
        QVERIFY(!store.trimClip(video, false, 6000000));
        QVERIFY(!store.trimClip(video, true, 1000000));
        QVERIFY(!store.moveClip(video, 1000000));
        QVERIFY(!store.splitClips({video}, 3000000));
        QVERIFY(!store.removeClip(video));
        QVERIFY(!store.unlinkClip(video));
        QVERIFY(!store.removeTrack(videoTrack));
        QVERIFY(!store.dropOnTimeline(assetId, true, 1000000, videoTrack, {}));
        QCOMPARE(store.currentProject(), locked);

        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("tracks"), initial.value("tracks"));
        QVERIFY(store.trimClip(video, false, 6000000));
    }

    /** Preserves a short, locked caption when editing a different track. */
    void preservesShortSubtitleDuringMediaMove()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        QVERIFY(!writeManifest(directory, QJsonDocument(mediaManifest()).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        QVERIFY(store.insertAsset(assetId, 0));
        const QString subtitleId = saveSubtitle(store, {}, "A cue", 1000000, 1000001);
        QVERIFY(!subtitleId.isEmpty());
        const auto initial = store.currentProject();
        const auto caption = initial.value("clips").toList().constLast().toMap();
        const auto videoId = initial.value("avLinks").toList().first().toMap().value("videoClipId").toString();
        QCOMPARE(caption.value("id").toString(), subtitleId);
        QVERIFY(store.setTrackLocked(caption.value("trackId").toString(), true));

        QVERIFY(store.moveClip(videoId, 2000000));
        const auto edited = store.currentProject().value("clips").toList();
        QVERIFY(edited.contains(caption));
    }

    /** Duplicates a linked pair at the playhead without overwriting existing clips. */
    void duplicatesLinkedMedia()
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

    /** Keeps copied clips, offsets and links after a cut and across repeated pastes. */
    void pastesMixedSelectionAfterCut()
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

    /** Keeps the vertical order and spacing of subtitles in the preview and committed move. */
    void movesSelectionWithItsTrackOffsets()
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

    /** Overwrites covered subtitle ranges across tracks and keeps text and rebased word times. */
    void overwritesSubtitlesDuringGroupDrop()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        const QString track = QStringLiteral("00000000-0000-4000-8000-000000000301");
        const QString covered = QStringLiteral("00000000-0000-4000-8000-000000000302");
        const auto text = QJsonObject{{"kind", "freeText"}, {"language", "en"}, {"text", "Long caption"}};
        const QJsonArray translations{QJsonObject{{"kind", "freeText"}, {"language", "fr"}, {"text", "Traduction"}}};
        const QJsonArray words{QJsonObject{{"startUs", 0}, {"endUs", 4000000}},
                               QJsonObject{{"startUs", 4000000}, {"endUs", 6000000}},
                               QJsonObject{{"startUs", 6000000}, {"endUs", 8000000}}};
        auto manifest = minimalManifest();
        manifest["tracks"] = QJsonArray{QJsonObject{{"id", track}, {"kind", "subtitle"}}};
        manifest["clips"] = QJsonArray{
            QJsonObject{{"id", covered}, {"trackId", track}, {"inUs", 1000000}, {"outUs", 9000000},
                        {"content", text}, {"translations", translations}, {"words", words}},
            QJsonObject{{"id", "00000000-0000-4000-8000-000000000303"}, {"trackId", track},
                        {"inUs", 9000000}, {"outUs", 9000500}, {"content", text}}
        };
        QVERIFY(!writeManifest(directory, QJsonDocument(manifest).toJson()).isEmpty());
        ProjectStore store(directory.path());
        QVERIFY(store.openProject(fixtureId));
        for (const int in : {5000000, 15000000, 16000000})
            QVERIFY(store.importSubtitles({QVariantMap{{"inUs", in}, {"outUs", in + 2000000}, {"text", "Cue"}}}));

        const auto initial = store.currentProject();
        const auto clips = initial.value("clips").toList();
        const QString lower = clips[3].toMap().value("id").toString();
        const QVariantList selection{lower, clips[4].toMap().value("id")};
        const auto preview = store.previewDrop(lower, false, 4000000, track, {}, selection)
                                 .value("clips").toList();
        QCOMPARE(preview.size(), 5);
        const auto left = preview[0].toMap();
        const auto right = preview[1].toMap();
        QCOMPARE(left.value("id").toString(), covered);
        QVERIFY(right.value("id").toString() != covered);
        QCOMPARE(left.value("inUs").toLongLong(), 1000000);
        QCOMPARE(left.value("outUs").toLongLong(), 4000000);
        QCOMPARE(right.value("inUs").toLongLong(), 6000000);
        QCOMPARE(right.value("outUs").toLongLong(), 9000000);
        QVERIFY(!left.contains("sourceInUs") && !right.contains("sourceInUs"));
        QCOMPARE(left.value("content"), clips[0].toMap().value("content"));
        QCOMPARE(right.value("translations"), clips[0].toMap().value("translations"));
        const QVariantList leftWords{QVariantMap{{"startUs", 0}, {"endUs", 3000000}}};
        const QVariantList rightWords{QVariantMap{{"startUs", 0}, {"endUs", 1000000}},
                                      QVariantMap{{"startUs", 1000000}, {"endUs", 3000000}}};
        QCOMPARE(left.value("words").toList(), leftWords);
        QCOMPARE(right.value("words").toList(), rightWords);
        QCOMPARE(preview[2], clips[1]);
        QCOMPARE(preview[3].toMap().value("trackId").toString(), track);
        QCOMPARE(preview[4].toMap().value("trackId"), clips[2].toMap().value("trackId"));
        QVERIFY(std::none_of(preview.cbegin(), preview.cend(), [&clips](const QVariant &entry) {
            return entry.toMap().value("id") == clips[2].toMap().value("id");
        }));
        QCOMPARE(store.currentProject(), initial);
        QVERIFY(store.dropOnTimeline(lower, false, 4000000, track, {}, selection));
        QCOMPARE(store.currentProject().value("clips").toList(), preview);
        QVERIFY(store.undo());
        QCOMPARE(store.currentProject().value("clips").toList(), clips);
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

    /** Reports two failures separately even when they have the same diagnostic. */
    void reportsRepeatedProjectErrors()
    {
        QTemporaryDir directory;
        QVERIFY(directory.isValid());
        ProjectStore store(directory.path());
        QSignalSpy failure(&store, &ProjectStore::errorMessageChanged);
        QVERIFY(!store.openProject(fixtureId));
        const QString message = store.errorMessage();
        QVERIFY(!message.isEmpty());
        QVERIFY(!store.openProject(fixtureId));
        QCOMPARE(store.errorMessage(), message);
        QCOMPARE(failure.size(), 2);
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
