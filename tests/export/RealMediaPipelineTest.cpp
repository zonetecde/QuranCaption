#include "MediaPipelineTest.h"

#include "export/mp4/Mp4Export.h"
#include "media/preview/MediaPreview.h"
#include "media/thumbnails/TimelineMedia.h"
#include "ui/project/ProjectStore.h"

#include <QFile>
#include <QTemporaryDir>
#include <QVideoSink>
#include <QtTest>

namespace {

/** Reads the center pixel for a solid-color source frame. */
QColor centerColor(const QVariant &frame)
{
    const auto image = frame.value<QImage>();
    return image.isNull() ? QColor{} : image.pixelColor(image.width() / 2, image.height() / 2);
}

}

void MediaPipelineTest::importsPreviewsAndExportsMedia()
{
    const QString red = qEnvironmentVariable("QURANCAPTION_TEST_RED");
    const QString blue = qEnvironmentVariable("QURANCAPTION_TEST_BLUE");
    const QString artifacts = qEnvironmentVariable("QURANCAPTION_TEST_MEDIA_OUTPUT");
    if (red.isEmpty() || blue.isEmpty() || artifacts.isEmpty())
        QSKIP("Set the paths to the red A/V and blue video fixtures and a scratch output folder.");
    QTemporaryDir projects;
    QVERIFY(projects.isValid());
    ProjectStore store(projects.path());
    QVERIFY(store.createProject("Composition", "captionVideo", "landscape", "notSet"));
    store.importMedia(QUrl::fromLocalFile(red));
    QTRY_VERIFY_WITH_TIMEOUT(!store.importing(), 16000);
    store.importMedia(QUrl::fromLocalFile(blue));
    QTRY_VERIFY_WITH_TIMEOUT(!store.importing(), 16000);
    const auto sources = store.currentProject().value("assets").toList();
    QCOMPARE(sources.size(), 2);
    const QString base = sources.first().toMap().value("id").toString();
    QVERIFY(store.insertAsset(base, 0));
    QVERIFY(store.answerCanvasOffer(true));
    const QString top = sources.last().toMap().value("id").toString();
    QVERIFY(store.insertAsset(top, 1000000));
    QVERIFY(!store.saveSubtitle({}, "Caption example", 200000, 700000).isEmpty());
    const QString translation = store.saveSubtitle({}, "Translation example", 700000, 1200000);
    QVERIFY(!translation.isEmpty());
    QVERIFY(store.addTrack("subtitle"));
    const auto topTrack = store.currentProject().value("tracks").toList().constLast().toMap();
    QVERIFY(store.moveClip(translation, 250000, topTrack.value("id").toString()));

    QVideoSink sink;
    MediaPreview preview(store);
    preview.setVideoSink(&sink);
    preview.seek(100000);
    QTRY_VERIFY_WITH_TIMEOUT(centerColor(preview.captureFrame()).red() > 200, 15000);
    preview.seek(1250000);
    QTRY_VERIFY_WITH_TIMEOUT(centerColor(preview.captureFrame()).blue() > 200, 15000);
    preview.seek(2400000);
    QTRY_VERIFY_WITH_TIMEOUT(centerColor(preview.captureFrame()).red() > 200, 15000);

    // Let the export backend acquire its own codec threads.
    preview.setVideoSink(nullptr);
    TimelineMedia media(store);
    media.requestThumbnails(base, QVariantList{100000});
    QTRY_VERIFY_WITH_TIMEOUT(!media.thumbnail(base, 100000).isEmpty(), 15000);
    media.requestWaveform(base);
    QTRY_VERIFY_WITH_TIMEOUT(!media.waveform(base).isEmpty(), 15000);

    const QDir output(artifacts);
    QVERIFY(output.exists());
    const auto full = QUrl::fromLocalFile(output.filePath("full.mp4"));
    const auto range = QUrl::fromLocalFile(output.filePath("range.mp4"));
    QVERIFY(QFile(full.toLocalFile()).exists() == false);
    QVERIFY(QFile(range.toLocalFile()).exists() == false);
    Mp4Export exportJob(store);
    QVERIFY(exportJob.available());
    exportJob.start(full);
    QTRY_VERIFY_WITH_TIMEOUT(!exportJob.running(), 60000);
    QVERIFY2(exportJob.errorMessage().isEmpty(), qPrintable(exportJob.errorMessage()));
    QCOMPARE(exportJob.output(), full);
    exportJob.prepareRange(800000, 2300000);
    QTRY_VERIFY_WITH_TIMEOUT(!exportJob.running(), 60000);
    QVERIFY2(exportJob.errorMessage().isEmpty(), qPrintable(exportJob.errorMessage()));
    QVERIFY(exportJob.isPreparedRange(800000, 2300000));
    exportJob.startRange(range, 800000, 2300000);
    QTRY_VERIFY_WITH_TIMEOUT(!exportJob.running(), 60000);
    QCOMPARE(exportJob.output(), range);

    exportJob.startRange(QUrl::fromLocalFile(output.filePath("cancelled.mp4")), 0, 2600000);
    QVERIFY(exportJob.cancelAvailable());
    exportJob.cancel();
    QTRY_VERIFY_WITH_TIMEOUT(!exportJob.running(), 30000);
    QVERIFY(!QFile::exists(output.filePath("cancelled.mp4")));
}
