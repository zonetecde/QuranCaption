#include "SubtitleCommandsTest.h"
#include "fixtures/ProjectFixtures.h"
#include "subtitles/edit/AlignmentProposal.h"

#include <QtTest>

void SubtitleCommandsTest::bindsAlignmentToAudio()
{
    using namespace ProjectFixtures;
    QTemporaryDir directory;
    auto manifest = mediaManifest();
    const auto track = QStringLiteral("00000000-0000-4000-8000-000000000250");
    manifest["initialWorkflow"] = "recitation";
    manifest["quranTrackId"] = track;
    manifest["tracks"] = QJsonArray{QJsonObject{{"id", track}, {"kind", "subtitle"}}};
    QVERIFY(!writeManifest(directory, QJsonDocument(manifest).toJson()).isEmpty());
    ProjectStore store(directory.path());
    QVERIFY(store.openProject(fixtureId));
    QVERIFY(store.insertAsset(assetId, 0));
    const auto before = store.currentProject();
    const auto audio = before.value("avLinks").toList().first().toMap().value("audioClipId");
    const QVariantMap cue{{"formulaId", "istiadha"}, {"inUs", 0}, {"outUs", 500000}};
    QString error;
    const auto proposal = AlignmentProposal::prepare(before, {cue}, error);
    QVERIFY2(error.isEmpty(), qPrintable(error));
    QCOMPARE(proposal.clips.first().toMap().value("audioClipId"), audio);
    QVERIFY(store.applyAlignment(proposal));
    QCOMPARE(store.currentProject().value("clips").toList().last().toMap().value("audioClipId"), audio);
}

void SubtitleCommandsTest::appliesReviewedAlignment()
{
    QTemporaryDir directory;
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Alignment", "recitation", "landscape", "notSet"));
    const auto initial = store.currentProject();
    QCOMPARE(initial.value("segmentationMode").toString(), "ai");
    QVERIFY(store.setSegmentationMode("manual"));
    QVERIFY(store.createProject("Second", "recitation", "landscape", "notSet"));
    QCOMPARE(store.currentProject().value("segmentationMode").toString(), "ai");
    QVERIFY(store.openProject(initial.value("id").toString()));
    QCOMPARE(store.currentProject().value("segmentationMode").toString(), "manual");
    QVERIFY(store.setSegmentationMode("ai"));
    QVariantMap verse{{"surah", 1}, {"ayah", 1}, {"firstWord", 0}, {"lastWord", 3},
                      {"inUs", 500000}, {"outUs", 850000}};
    QVariantMap formula{{"formulaId", "istiadha"}, {"inUs", 0}, {"outUs", 500000}};
    const QVariantList cues{formula, verse};
    QString error;
    const auto before = store.currentProject();
    const auto proposal = AlignmentProposal::prepare(before, cues, error);
    QVERIFY2(error.isEmpty(), qPrintable(error));
    QCOMPARE(proposal.clips.size(), 2);
    QCOMPARE(store.currentProject(), before);
    QVERIFY(store.applyAlignment(proposal));
    QCOMPARE(store.currentProject().value("segmentationMode").toString(), "manual");
    const auto clips = store.currentProject().value("clips").toList();
    QCOMPARE(clips, proposal.clips);
    QCOMPARE(clips.last().toMap().value("trackId"), initial.value("quranTrackId"));
    QCOMPARE(clips.first().toMap().value("content").toMap().value("formulaId"), "istiadha");
    QCOMPARE(store.currentProject().value("revision").toLongLong(), before.value("revision").toLongLong() + 1);
    const auto overlap = AlignmentProposal::prepare(store.currentProject(), cues, error);
    QCOMPARE(overlap.conflicts.size(), 2);
    QVERIFY(!store.applyAlignment(overlap));
    QVERIFY(store.applyAlignment(overlap, true));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList(), clips);
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), initial.value("clips"));
    QCOMPARE(store.currentProject().value("segmentationMode").toString(), "ai");
    QVERIFY(!store.applyAlignment(proposal));
    QVERIFY(AlignmentProposal::prepare(initial, {verse, formula}, error).clips.isEmpty());
    verse["firstWord"] = "invalid";
    QVERIFY(AlignmentProposal::prepare(initial, {verse}, error).clips.isEmpty());
    verse["firstWord"] = 0;
    verse["lastWord"] = 400;
    QVERIFY(AlignmentProposal::prepare(initial, {formula, verse}, error).clips.isEmpty());
    verse.remove("firstWord");
    QVERIFY(AlignmentProposal::prepare(initial, {verse}, error).clips.isEmpty());
    QVERIFY(store.setTrackLocked(initial.value("quranTrackId").toString(), true));
    QVERIFY(AlignmentProposal::prepare(store.currentProject(), cues, error).clips.isEmpty());
}
