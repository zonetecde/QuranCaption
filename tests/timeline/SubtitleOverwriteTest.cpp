#include "TimelineDropTest.h"

#include "fixtures/ProjectFixtures.h"

#include <QtTest>

#include <algorithm>

using namespace ProjectFixtures;

void TimelineDropTest::preservesShortSubtitleDuringMediaMove()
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

void TimelineDropTest::overwritesSubtitlesDuringGroupDrop()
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
