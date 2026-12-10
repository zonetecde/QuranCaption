#include "SubtitleCommandsTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void SubtitleCommandsTest::editsSubtitleEdgesWithoutSourceOffsets()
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

void SubtitleCommandsTest::authorsRecitationCuesAtPlayhead()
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
    QVERIFY(store.appendSubtitleContent(silence, 5500000, -1).isEmpty());
    for (const auto &preset : store.subtitleFormulas())
        QVERIFY(preset.toMap().value("id") != QStringLiteral("silence"));
    QCOMPARE(store.subtitleAppendStart(), 4500003);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList().size(), 1);
}

void SubtitleCommandsTest::placesOverlappingSubtitlesOnAvailableTracks()
{
    QTemporaryDir directory;
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Placement", "captionVideo", "portrait", "notSet"));
    const QVariantMap formula{{"kind", "presetFormula"}, {"formulaId", "basmala"}, {"formulaVersion", 1}};
    QVERIFY(!store.appendSubtitleContent(formula, 1000000, 0).isEmpty());
    QVERIFY(store.addTrack("subtitle"));
    const QString lockedId = store.currentProject().value("tracks").toList().last().toMap().value("id").toString();
    QVERIFY(store.setTrackLocked(lockedId, true));
    QVERIFY(store.addTrack("subtitle"));
    const auto tracks = store.currentProject().value("tracks").toList();
    const QString freeId = tracks.last().toMap().value("id").toString();
    QCOMPARE(store.previewSubtitleTrack(800000, 1200000, {}), freeId);

    QVERIFY(!store.appendSubtitleContent(formula, 1200000, 800000).isEmpty());
    const auto clips = store.currentProject().value("clips").toList();
    QCOMPARE(clips.last().toMap().value("trackId").toString(), freeId);
    QCOMPARE(store.currentProject().value("tracks").toList(), tracks);

    const auto newLane = store.previewSubtitleTrack(900000, 1100000, {});
    QVERIFY(!newLane.isEmpty());
    for (const auto &track : tracks)
        QVERIFY(track.toMap().value("id").toString() != newLane);
    QCOMPARE(store.currentProject().value("tracks").toList(), tracks);
    QVERIFY(!store.appendSubtitleContent(formula, 1100000, 900000).isEmpty());
    const auto expanded = store.currentProject();
    const auto expandedTracks = expanded.value("tracks").toList();
    QCOMPARE(expandedTracks.size(), tracks.size() + 1);
    QCOMPARE(expandedTracks.last().toMap().value("kind").toString(), "subtitle");
    QCOMPARE(expanded.value("clips").toList().last().toMap().value("trackId"), expandedTracks.last().toMap().value("id"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("tracks").toList(), tracks);
    QCOMPARE(store.currentProject().value("clips").toList(), clips);
    QVERIFY(!store.appendSubtitleContent(formula, 1200000, 1000000).isEmpty());
    QCOMPARE(store.currentProject().value("clips").toList().last().toMap().value("trackId"), clips.first().toMap().value("trackId"));
}

void SubtitleCommandsTest::respectsSelectedSubtitleTrack()
{
    QTemporaryDir directory;
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Target", "captionVideo", "portrait", "notSet"));
    QVERIFY(store.addTrack("subtitle"));
    QVERIFY(store.addTrack("audio"));
    const auto audio = store.currentProject().value("tracks").toList().last().toMap().value("id").toString();
    QVERIFY(store.addTrack("subtitle"));
    const auto target = store.currentProject().value("tracks").toList().last().toMap().value("id").toString();
    const QVariantMap formula{{"kind", "presetFormula"}, {"formulaId", "basmala"}, {"formulaVersion", 1}};
    QVERIFY(!store.appendSubtitleContent(formula, 2000000, 1000000, target).isEmpty());
    const auto placed = store.currentProject();
    QVERIFY(store.previewSubtitleTrack(1500000, 3000000, target).isEmpty());
    QVERIFY(store.previewSubtitleTrack(2000000, 3000000, audio).isEmpty());
    QCOMPARE(placed.value("clips").toList().last().toMap().value("trackId").toString(), target);

    QVERIFY(store.appendSubtitleContent(formula, 3000000, 1500000, target).isEmpty());
    QCOMPARE(store.errorMessage(), qtTrId("editor.subtitle.selectedTrackOccupied"));
    QVERIFY(store.appendSubtitleContent(formula, 3000000, 2000000, audio).isEmpty());
    QCOMPARE(store.errorMessage(), qtTrId("editor.subtitle.selectSubtitleTrack"));
    QVERIFY(store.appendSubtitleContent(formula, 3000000, 2000000, "missing").isEmpty());
    QCOMPARE(store.currentProject(), placed);

    QVERIFY(store.setTrackLocked(target, true));
    const auto locked = store.currentProject();
    QVERIFY(store.appendSubtitleContent(formula, 3000000, 2000000, target).isEmpty());
    QCOMPARE(store.errorMessage(), qtTrId("editor.subtitle.selectedTrackLocked"));
    QCOMPARE(store.currentProject(), locked);
    QVERIFY(store.undo());
    QVERIFY(!store.appendSubtitleContent(formula, 3000000, 2000000, target).isEmpty());
}
