#include "SubtitleCommandsTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

using namespace ProjectFixtures;

void SubtitleCommandsTest::savesOfflineVerseAndFormula()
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
    const auto picker = store.quranPickerVerse(1, 1);
    const auto annotations = picker.value("annotations").toList();
    QCOMPARE(annotations.size(), picker.value("words").toStringList().size());
    QCOMPARE(annotations.first().toMap().value("translation").toString(), QStringLiteral("In (the) name"));
    QCOMPARE(annotations.first().toMap().value("transliteration").toString(), QStringLiteral("bis'mi"));
    QCOMPARE(store.quranPickerVerse(1, 1, verse.value("corpusVersion").toString()).value("annotations").toList(), annotations);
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

void SubtitleCommandsTest::reservesQuranTrack()
{
    QTemporaryDir directory;
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Quran", "recitation", "portrait", "notSet"));
    const auto quran = store.currentProject().value("quranTrackId").toString();
    QVERIFY(!quran.isEmpty());
    QCOMPARE(store.trackName(quran), qtTrId("editor.timeline.quranTrack"));
    QVERIFY(store.addTrack("subtitle"));
    const auto other = store.currentProject().value("tracks").toList().last().toMap().value("id").toString();
    QVERIFY(store.moveTrack(quran, -1));
    QCOMPARE(store.previewSubtitleTrack(0, 1000000, other), quran);
    const QVariantMap formula{{"kind", "presetFormula"}, {"formulaId", "basmala"}, {"formulaVersion", 1}};
    const auto id = store.appendSubtitleContent(formula, 1000000, 0, other);
    QVERIFY(!id.isEmpty());
    const auto before = store.currentProject();
    QCOMPARE(before.value("clips").toList().first().toMap().value("trackId").toString(), quran);
    QCOMPARE(store.subtitleAppendStart(), 1000000);
    QVERIFY(store.previewSubtitleTrack(0, 1000000, other).isEmpty());
    QVERIFY(store.appendSubtitleContent(formula, 1000000, 0, other).isEmpty());
    QVERIFY(store.previewDrop(id, false, 0, other, {}).isEmpty());
    QVERIFY(store.previewDrop(id, false, 0, {}, "subtitleAbove").isEmpty());
    QVERIFY(!store.moveClip(id, 0, other));
    QVERIFY(store.duplicateClips({id}, 0).isEmpty());
    QVERIFY(!store.removeTrack(quran));
    QCOMPARE(store.currentProject(), before);
    QVERIFY(!store.duplicateClips({id}, 1000000).isEmpty());
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips"), before.value("clips"));
    QVERIFY(store.setTrackLocked(quran, true));
    QVERIFY(store.previewSubtitleTrack(1000000, 2000000, other).isEmpty());
    QVERIFY(store.appendSubtitleContent(formula, 2000000, 1000000, other).isEmpty());
}

void SubtitleCommandsTest::roundTripsTranscriptBlocks()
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
