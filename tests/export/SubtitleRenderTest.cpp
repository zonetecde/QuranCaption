#include "MediaPipelineTest.h"

#include "media/preview/MediaPreview.h"
#include "subtitles/render/SubtitleRender.h"
#include "ui/project/ProjectStore.h"

#include <QPainter>
#include <QQmlEngine>
#include <QQuickImageProvider>
#include <QTemporaryDir>
#include <QtTest>

namespace {

/** Paints isolated captions in timeline draw order as the reference composite. */
QImage composite(QImage frame, const QStringList &bottomToTop)
{
    QPainter painter(&frame);
    for (const QString &text : bottomToTop)
        SubtitleRender::paint(painter, QRectF(frame.rect()), {text});
    painter.end();
    return frame;
}

}

void MediaPipelineTest::rendersOverlappingSubtitleTracks()
{
    QTemporaryDir directory;
    QVERIFY(directory.isValid());
    ProjectStore store(directory.path());
    QVERIFY(store.createProject("Overlay", "captionVideo", "portrait", "notSet"));
    for (int i = 0; i < 4; ++i)
        QVERIFY(store.addTrack("subtitle"));
    const auto tracks = store.currentProject().value("tracks").toList();
    /** Gets the identifier of a track in bottom-to-top order. */
    const auto trackId = [&tracks](int index) { return tracks.at(index).toMap().value("id").toString(); };
    /** Places a cue on the primary track, then moves it to the requested track. */
    const auto place = [&](const QString &text, qint64 in, qint64 out, int track) {
        const QString clip = store.saveSubtitle({}, text, in, out);
        return !clip.isEmpty() && store.moveClip(clip, in, trackId(track));
    };
    QVERIFY(place("Traduction\nsur deux lignes", 1000000, 2500000, 1));
    QVERIFY(place("Original", 1500000, 3000000, 2));
    QVERIFY(place("Hidden", 0, 4000000, 3));
    QVERIFY(store.setTrackOutputEnabled(trackId(3), false));
    QVERIFY(!store.saveSubtitle({}, "Permanent title", 0, 4000000).isEmpty());
    const auto project = store.currentProject();
    const auto ordered = SubtitleRender::clipsInTrackOrder(project.value("tracks").toList(), project.value("clips").toList());
    QCOMPARE(SubtitleRender::textsAt(ordered, 1500000), (QStringList{"Original", "Traduction\nsur deux lignes", "Permanent title"}));

    MediaPreview preview(store);
    preview.seek(4000000);
    const QImage empty = preview.captureFrame().value<QImage>();
    QVERIFY(!empty.isNull());
    const QStringList all{"Permanent title", "Traduction\nsur deux lignes", "Original"};
    preview.seek(0);
    const QImage title = preview.captureFrame().value<QImage>();
    QVERIFY(title != empty);
    QCOMPARE(title, composite(empty, {all[0]}));
    preview.seek(1000000);
    QCOMPARE(preview.captureFrame().value<QImage>(), composite(empty, {all[0], all[1]}));
    preview.seek(1500000);
    QCOMPARE(preview.captureFrame().value<QImage>(), composite(empty, all));
    QQmlEngine engine;
    SubtitleRender::installImageProvider(engine);
    auto *provider = static_cast<QQuickImageProvider *>(engine.imageProvider("subtitles"));
    QVERIFY(provider);
    const auto overlay = provider->requestImage(preview.subtitleSource().path().mid(1), nullptr, QSize(1080, 1920));
    QImage transparent(overlay.size(), QImage::Format_ARGB32_Premultiplied);
    transparent.fill(Qt::transparent);
    QCOMPARE(overlay, composite(transparent, all));
    preview.seek(2500000);
    QCOMPARE(preview.captureFrame().value<QImage>(), composite(empty, {all[0], all[2]}));
    preview.seek(3000000);
    QCOMPARE(preview.captureFrame().value<QImage>(), title);
}
