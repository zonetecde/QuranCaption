#include "MediaPipelineTest.h"
#include "composition/CompositionPlanner.h"
#include "export/mp4/qt/QtEncodeJob.h"
#include "media/preview/MediaPreview.h"
#include "media/thumbnails/TimelineMedia.h"
#include "ui/project/ProjectStore.h"
#ifdef Q_OS_WIN
#include "export/mp4/ffmpeg/Mp4OfflineExport.h"
#endif

#include <QMediaPlayer>
#include <QStandardPaths>
#include <QTemporaryDir>
#include <QVideoSink>
#include <QtTest>

void MediaPipelineTest::importsAndExportsStillImage()
{
    QTemporaryDir directory;
    QImage photo(160, 90, QImage::Format_ARGB32);
    photo.fill(Qt::red);
    const auto source = directory.filePath("photo.png");
    QVERIFY(photo.save(source));
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Still", "captionVideo", "landscape", "notSet"));
    store.importMedia(QUrl::fromLocalFile(source));
    QTRY_VERIFY_WITH_TIMEOUT(!store.importing(), 16000);
    const auto assets = store.currentProject().value("assets").toList();
    QCOMPARE(assets.size(), 1);
    const QString id = assets.first().toMap().value("id").toString();
    QVERIFY(store.insertAsset(id, 1000000));
    const auto clip = store.currentProject().value("clips").toList().first().toMap();
    QCOMPARE(clip.value("outUs").toLongLong(), 6000000LL);
    QVERIFY(store.trimClip(clip.value("id").toString(), false, 8000000));
    QVERIFY(store.trimClip(clip.value("id").toString(), true, 0));
    const auto projectId = store.currentProject().value("id").toString();
    QVERIFY(store.openProject(projectId));
    const auto extended = store.currentProject().value("clips").toList().first().toMap();
    QCOMPARE(extended.value("outUs").toLongLong(), 8000000LL);
    QCOMPARE(extended.value("inUs").toLongLong(), 0LL);
    QVERIFY(QFile::remove(source));
    MediaPreview preview(store);
    QVideoSink sink;
    preview.setVideoSink(&sink);
    preview.seek(7100000);
    const auto frame = preview.captureFrame().value<QImage>();
    QVERIFY(!frame.isNull());
    QCOMPARE(frame.pixelColor(frame.rect().center()), QColor(Qt::red));
    TimelineMedia media(store);
    media.requestThumbnails(id, {7100000});
    QVERIFY(!media.thumbnail(id, 7100000).isEmpty());

    const auto plan = CompositionPlanner::forExport(store.currentProject(), [&](const QString &asset) {
        return store.assetUrl(asset);
    }, 7000000, 7300000);
    QCOMPARE(plan.segments.size(), 1);
    QVERIFY(plan.segments.first().picture.still);
    const auto output = QUrl::fromLocalFile(directory.filePath("qt.mp4"));
    QtEncodeJob encoder(output, plan.segments, {}, photo.size(), 25, Qt::black, [](double) {});
    const auto error = encoder.encode();
    QVERIFY2(error.isEmpty(), qPrintable(error));
    QList<QUrl> exports{output};
#ifdef Q_OS_WIN
    if (!QStandardPaths::findExecutable("ffmpeg").isEmpty()) {
        const auto offline = QUrl::fromLocalFile(directory.filePath("ffmpeg.mp4"));
        QVERIFY(encodeOfflineMp4(plan.segments, offline, {}, photo.size(), 25, Qt::black, [](double) {}));
        exports << offline;
    }
#endif
    for (const auto &file : exports) {
        QMediaPlayer player;
        QVideoSink exported;
        player.setVideoSink(&exported);
        player.setSource(file);
        player.play();
        QTRY_VERIFY_WITH_TIMEOUT(exported.videoFrame().isValid(), 5000);
        const auto picture = exported.videoFrame().toImage();
        QVERIFY(picture.pixelColor(picture.rect().center()).red() > 200);
    }
}
