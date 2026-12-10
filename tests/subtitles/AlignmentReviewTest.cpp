#include "SubtitleCommandsTest.h"
#include "fixtures/ProjectFixtures.h"
#include "subtitles/corpus/QuranCatalog.h"
#include "subtitles/edit/AlignmentProposal.h"
#include <QtTest>

namespace {
/** Creates a complete verse unless the test specifies a zero-based subrange. */
QVariantMap cue(int surah, int ayah, int first = 0, int last = -1)
{
    const auto words = QuranCatalog::verseWords(surah, ayah, QuranCatalog::historicalEdition);
    return {{"surah", surah}, {"ayah", ayah}, {"firstWord", first},
            {"lastWord", last < 0 ? words.size() - 1 : last}};
}

/** Returns the chronological review reasons for consecutive one-second cues. */
QStringList issues(const QVariantMap &project, QVariantList cues)
{
    for (qsizetype i = 0; i < cues.size(); ++i) {
        auto item = cues[i].toMap();
        item["inUs"] = i * 1000000;
        item["outUs"] = (i + 1) * 1000000;
        cues[i] = item;
    }
    QString error;
    QStringList result;
    for (const auto &clip : AlignmentProposal::prepare(project, cues, error).clips)
        result.append(clip.toMap().value("reviewIssue").toString());
    return result;
}
}

void SubtitleCommandsTest::flagsAlignmentPassages()
{
    QTemporaryDir directory;
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Review", "recitation", "landscape", "notSet"));
    const auto project = store.currentProject();
    auto low = cue(1, 1, 0, 0);
    low["confidence"] = 0.75;
    auto high = cue(1, 1, 1, 1);
    high["confidence"] = 0.7501;
    QCOMPARE(issues(project, {low, high}), QStringList({"lowConfidence", ""}));
    QCOMPARE(issues(project, {low, cue(1, 1, 2, 3)}), QStringList({"missingWords", "missingWords"}));
    QCOMPARE(issues(project, {cue(1, 1, 0, 1), cue(1, 2)}), QStringList({"missingWords", "missingWords"}));
    QCOMPARE(issues(project, {cue(1, 1), cue(1, 3)}), QStringList({"missingWords", "missingWords"}));
    QCOMPARE(issues(project, {cue(1, 1), cue(1, 1), cue(1, 2)}), QStringList({"", "", ""}));
    QCOMPARE(issues(project, {cue(1, 6), cue(1, 7), cue(112, 1)}), QStringList({"", "", ""}));
    QCOMPARE(issues(project, {cue(2, 54), cue(2, 55), cue(2, 80), cue(2, 81)}), QStringList({"", "", "", ""}));
    QCOMPARE(issues(project, {cue(1, 1), cue(2, 50, 0, 1), cue(2, 50, 2, 3), cue(1, 2)}),
             QStringList({"", "unexpectedPassage", "unexpectedPassage", ""}));
    QCOMPARE(issues(project, {cue(2, 55), cue(2, 80), cue(2, 56)}), QStringList({"", "unexpectedPassage", ""}));
    auto warning = high;
    warning["coverageWarning"] = true;
    QCOMPARE(issues(project, {warning}), QStringList({"missingWords"}));
}

void SubtitleCommandsTest::preservesAlignmentMetadata()
{
    QTemporaryDir directory;
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Timings", "recitation", "landscape", "notSet"));
    auto fragment = cue(1, 1, 1, 2);
    fragment.insert("inUs", 5000000);
    fragment.insert("outUs", 6000000);
    fragment.insert("confidence", 0.7);
    QVariantList words{QVariantMap{{"word", 2}, {"startUs", 0}, {"endUs", 400000}},
                       QVariantMap{{"word", 3}, {"startUs", 500000}, {"endUs", 1000000}}};
    fragment["words"] = words;
    QString error;
    auto invalid = fragment;
    invalid["words"] = QVariantList{QVariantMap{{"word", 4}, {"startUs", 0}, {"endUs", 1000000}}};
    QVERIFY(AlignmentProposal::prepare(store.currentProject(), {invalid}, error).clips.isEmpty());
    invalid["words"] = QVariantList{QVariantMap{{"word", 2}, {"startUs", 0}, {"endUs", 1000001}}};
    QVERIFY(AlignmentProposal::prepare(store.currentProject(), {invalid}, error).clips.isEmpty());
    const auto proposal = AlignmentProposal::prepare(store.currentProject(), {fragment}, error);
    QVERIFY2(store.applyAlignment(proposal), qPrintable(error));
    const QString projectId = proposal.projectId;
    const auto aligned = proposal.clips.first().toMap();
    const QVariantList expected{QVariantMap{{"unit", 0}, {"startUs", 0}, {"endUs", 400000}},
                               QVariantMap{{"unit", 1}, {"startUs", 500000}, {"endUs", 1000000}}};
    QCOMPARE(aligned.value("words").toList(), expected);
    QCOMPARE(aligned.value("confidence").toDouble(), 0.7);
    QCOMPARE(aligned.value("reviewIssue").toString(), "lowConfidence");
    ProjectStore reopened(directory.path());
    QVERIFY(reopened.openProject(projectId));
    QCOMPARE(reopened.currentProject().value("clips").toList().first().toMap(), aligned);
    const QString id = aligned.value("id").toString();
    QVERIFY(store.markSubtitleReviewed(id));
    QVERIFY(reopened.openProject(projectId));
    QVERIFY(reopened.currentProject().value("clips").toList().first().toMap().value("reviewed").toBool());
    QVERIFY(reopened.createProject("Other", "recitation", "landscape", "notSet"));
    QVERIFY(!reopened.markSubtitleReviewed(id));
    QVERIFY(reopened.openProject(projectId));
    QVERIFY(reopened.currentProject().value("clips").toList().first().toMap().value("reviewed").toBool());
    QVERIFY(store.undo());
    QVERIFY(store.trimClip(id, true, 5100000));
    const auto trimmed = store.currentProject().value("clips").toList().first().toMap();
    QCOMPARE(trimmed.value("words").toList().first().toMap().value("endUs").toLongLong(), 300000);
    QCOMPARE(trimmed.value("words").toList().last().toMap().value("startUs").toLongLong(), 400000);
    QVERIFY(store.undo());
    const auto content = aligned.value("content").toMap();
    QCOMPARE(store.saveSubtitleContent(id, content, 5000000, 6000000), id);
    const auto reviewed = store.currentProject().value("clips").toList().first().toMap();
    QVERIFY(!reviewed.contains("reviewIssue"));
    QCOMPARE(reviewed.value("words"), aligned.value("words"));
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList().first().toMap(), aligned);
    auto replacement = content;
    replacement["firstWord"] = 2;
    QCOMPARE(store.saveSubtitleContent(id, replacement, 5000000, 6000000), id);
    const auto narrowed = store.currentProject().value("clips").toList().first().toMap();
    const QVariantList remaining{QVariantMap{{"unit", 0}, {"startUs", 500000}, {"endUs", 1000000}}};
    QCOMPARE(narrowed.value("words").toList(), remaining);
    replacement["ayah"] = 2;
    QCOMPARE(store.saveSubtitleContent(id, replacement, 5000000, 6000000), id);
    const auto corrected = store.currentProject().value("clips").toList().first().toMap();
    QVERIFY(!corrected.contains("reviewIssue") && !corrected.contains("confidence") && !corrected.contains("words"));
}
