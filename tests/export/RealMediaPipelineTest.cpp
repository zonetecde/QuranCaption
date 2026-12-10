#include "MediaPipelineTest.h"

#include "export/mp4/Mp4Export.h"
#include "media/preview/MediaPreview.h"
#include "media/thumbnails/TimelineMedia.h"
#include "ui/project/ProjectStore.h"

#include <QAudioBuffer>
#include <QAudioBufferOutput>
#include <QAudioOutput>
#include <QDataStream>
#include <QFile>
#include <QMediaPlayer>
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

void MediaPipelineTest::playsContinuousAudioAtDoubleSpeed()
{
    QTemporaryDir directory;
    constexpr quint32 sampleRate = 48000;
    const QByteArray pcm = (QByteArray(48, char(144)) + QByteArray(48, char(112))).repeated(sampleRate * 8 / 96);
    QFile wave(directory.filePath("tone.wav"));
    QVERIFY(wave.open(QIODevice::WriteOnly));
    QDataStream header(&wave);
    header.setByteOrder(QDataStream::LittleEndian);
    header.writeRawData("RIFF", 4);
    header << quint32(36 + pcm.size());
    header.writeRawData("WAVEfmt ", 8);
    header << quint32(16) << quint16(1) << quint16(1) << sampleRate << sampleRate << quint16(1) << quint16(8);
    header.writeRawData("data", 4);
    header << quint32(pcm.size());
    QCOMPARE(wave.write(pcm), pcm.size());
    wave.close();
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Rate", "captionVideo", "portrait", "notSet"));
    store.importMedia(QUrl::fromLocalFile(wave.fileName()));
    QTRY_VERIFY_WITH_TIMEOUT(!store.importing(), 16000);
    const auto assets = store.currentProject().value("assets").toList();
    QCOMPARE(assets.size(), 1);
    QVERIFY(store.insertAsset(assets.first().toMap().value("id").toString(), 0));
    qint64 endUs = -1;
    qint64 largestJumpUs = 0;
    QAudioBufferOutput output;
    MediaPreview preview(store);
    auto *player = preview.findChild<QMediaPlayer *>();
    QVERIFY(player);
    player->audioOutput()->setVolume(0);
    player->setAudioBufferOutput(&output);
    QTRY_COMPARE(player->mediaStatus(), QMediaPlayer::LoadedMedia);
    connect(&output, &QAudioBufferOutput::audioBufferReceived, &preview, [&](const QAudioBuffer &buffer) {
        if (buffer.isValid() && buffer.startTime() >= 0) {
            if (endUs >= 0)
                largestJumpUs = qMax(largestJumpUs, qAbs(buffer.startTime() - endUs));
            endUs = buffer.startTime() + buffer.duration();
        }
    });
    preview.togglePlayback();
    QTRY_VERIFY(endUs >= 250000);
    preview.setPlaybackRate(2);
    QTRY_VERIFY_WITH_TIMEOUT(endUs >= 4500000, 4000);
    QVERIFY2(largestJumpUs < 1000, qPrintable(QString::number(largestJumpUs)));
    preview.seek(750000);
    QTRY_VERIFY(endUs >= 750000 && endUs < 2000000);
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
