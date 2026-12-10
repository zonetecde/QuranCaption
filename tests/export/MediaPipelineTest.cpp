#include "MediaPipelineTest.h"
#include "media/preview/MediaPreview.h"
#include "ui/project/ProjectStore.h"

#include "composition/CompositionPlanner.h"
#include "export/OutputFile.h"
#include "subtitles/io/SubtitleFile.h"

#include <QFile>
#include <QTemporaryDir>
#include <QtTest>

void MediaPipelineTest::changesPreviewSpeedDuringPlayback()
{
    QTemporaryDir directory;
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Rate", "captionVideo", "portrait", "notSet"));
    QVERIFY(!store.saveSubtitle({}, "Clock", 0, 10000000).isEmpty());
    MediaPreview preview(store);
    preview.setPlaybackRate(2);
    preview.togglePlayback();
    QElapsedTimer elapsed;
    elapsed.start();
    QTest::qWait(200);
    preview.setPlaybackRate(0.75);
    const auto changeUs = preview.positionUs();
    QVERIFY(qAbs(changeUs - elapsed.elapsed() * 2000) < 40000);
    elapsed.restart();
    QTest::qWait(200);
    preview.setPlaybackRate(1);
    QVERIFY(qAbs(preview.positionUs() - changeUs - elapsed.elapsed() * 750) < 40000);
    QVERIFY(preview.playing());
    QCOMPARE(preview.durationUs(), 10000000);
}

void MediaPipelineTest::compositionAgreesAtLayerBoundaries()
{
    const QVariantMap canvas{{"width", 320}, {"height", 180}, {"fpsNum", 30}, {"fpsDen", 1}};
    const QVariantList tracks{
        QVariantMap{{"id", "base"}, {"kind", "video"}},
        QVariantMap{{"id", "sound"}, {"kind", "audio"}},
        QVariantMap{{"id", "top"}, {"kind", "video"}},
        QVariantMap{{"id", "hidden"}, {"kind", "video"}, {"outputEnabled", false}}};
    const QVariantList clips{
        QVariantMap{{"id", "lower"}, {"trackId", "base"}, {"assetId", "red"},
                    {"inUs", 0}, {"outUs", 3000000}, {"sourceInUs", 200000}},
        QVariantMap{{"id", "audio"}, {"trackId", "sound"}, {"assetId", "red"},
                    {"inUs", 0}, {"outUs", 3000000}, {"sourceInUs", 200000}},
        QVariantMap{{"id", "upper"}, {"trackId", "top"}, {"assetId", "blue"},
                    {"inUs", 1000000}, {"outUs", 2000000}, {"sourceInUs", 300000}},
        QVariantMap{{"id", "ignored"}, {"trackId", "hidden"}, {"assetId", "hidden"},
                    {"inUs", 0}, {"outUs", 3000000}}};
    const QVariantList links{QVariantMap{{"audioClipId", "audio"}, {"videoClipId", "lower"}}};
    const QVariantMap project{{"canvas", canvas}, {"tracks", tracks}, {"clips", clips}, {"avLinks", links}};
    /** Resolves fixture IDs to distinct URLs without reading media. */
    const auto resolve = [](const QString &id) { return QUrl::fromLocalFile(id + ".mp4"); };
    const auto plan = CompositionPlanner::forExport(project, resolve, 500000, 2500000);
    QCOMPARE(plan.durationUs, 2000000);
    QCOMPARE(plan.segments.size(), 3);
    const QList<qint64> cuts{0, 500000, 1500000};
    for (qsizetype i = 0; i < cuts.size(); ++i) {
        const auto &segment = plan.segments[i];
        const qint64 timeUs = cuts[i] + 500000;
        const auto active = CompositionPlanner::at(project, timeUs);
        const auto picture = active.video.value(active.topVideoId);
        QCOMPARE(segment.inUs, cuts[i]);
        QCOMPARE(segment.picture.url, resolve(picture.value("assetId").toString()));
        QCOMPARE(segment.picture.inUs, picture.value("sourceInUs").toLongLong() + timeUs
                 - picture.value("inUs").toLongLong());
        QCOMPARE(segment.audio.size(), 1);
        QCOMPARE(segment.audio.first().inUs, timeUs + 200000);
        QVERIFY(active.pairedVideo.contains("lower"));
        QVERIFY(active.audio.isEmpty());
    }
}

void MediaPipelineTest::writesTimedTextAndChapters()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    SubtitleFile subtitles;
    const QVariantList tracks{QVariantMap{{"id", "subs"}, {"kind", "subtitle"}}};
    const QVariantMap content{{"kind", "freeText"}, {"text", "First caption"}, {"language", "en"}};
    const QVariantList clips{QVariantMap{{"trackId", "subs"}, {"inUs", 250000}, {"outUs", 1000000},
                                        {"content", content}}};
    const QVariantList markers{QVariantMap{{"name", "Intro"}, {"timeUs", 0}}};
    const QVariantMap project{{"clips", clips}, {"tracks", tracks}, {"markers", markers}};
    const auto srt = QUrl::fromLocalFile(directory.filePath("text.srt"));
    const auto vtt = QUrl::fromLocalFile(directory.filePath("text.vtt"));
    const auto chapters = QUrl::fromLocalFile(directory.filePath("chapters.txt"));
    QVERIFY(subtitles.available(project));
    QVERIFY(subtitles.save(project, srt, false).isEmpty());
    QVERIFY(subtitles.save(project, vtt, true).isEmpty());
    QVERIFY(subtitles.saveChapters(project, chapters).isEmpty());
    const auto cues = subtitles.readSrt(srt).value("cues").toList();
    QCOMPARE(cues.size(), 1);
    QCOMPARE(cues.first().toMap().value("text").toString(), QStringLiteral("First caption"));
    QCOMPARE(cues.first().toMap().value("inUs").toLongLong(), 250000);
    QCOMPARE(cues.first().toMap().value("outUs").toLongLong(), 1000000);
    QFile exportedVtt(vtt.toLocalFile());
    QVERIFY(exportedVtt.open(QIODevice::ReadOnly));
    QVERIFY(exportedVtt.readAll().startsWith("WEBVTT"));
    QFile exportedChapters(chapters.toLocalFile());
    QVERIFY(exportedChapters.open(QIODevice::ReadOnly));
    QVERIFY(exportedChapters.readAll().contains("Intro"));
}

void MediaPipelineTest::preservesLocalOutputOnAbort()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    const auto path = directory.filePath("existing.mp4");
    const auto destination = QUrl::fromLocalFile(path);
    QVERIFY(OutputFile::write(destination, [](QIODevice &file) { return file.write("original") == 8; }));
    QVERIFY(!OutputFile::write(destination, [](QIODevice &file) { return file.write("partial") == 7; },
                               [] { return false; }));
    QFile existing(path);
    QVERIFY(existing.open(QIODevice::ReadOnly));
    QCOMPARE(existing.readAll(), QByteArray("original"));
}

QTEST_MAIN(MediaPipelineTest)
