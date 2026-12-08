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
    QVERIFY(!store.appendSubtitleContent(silence, 5500000, -1).isEmpty());
    QCOMPARE(store.subtitleAppendStart(), 5500000);
    QVERIFY(store.undo());
    QVERIFY(store.undo());
    QCOMPARE(store.currentProject().value("clips").toList().size(), 1);
}
