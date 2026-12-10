#include "SubtitleRender.h"
#include "subtitles/corpus/QuranText.h"

#include <QHash>
#include <QImage>
#include <QJsonArray>
#include <QJsonDocument>
#include <QPainter>
#include <QQmlEngine>
#include <QQuickImageProvider>

namespace {

/** Adapts the shared caption painter to a transparent QML image. */
class SubtitleImages final : public QQuickImageProvider
{
public:
    /** Keeps subtitle generation synchronous with the displayed frame. */
    SubtitleImages() : QQuickImageProvider(QQuickImageProvider::Image) {}

    /** Decodes a self-contained caption ID and paints it at the project aspect ratio. */
    QImage requestImage(const QString &id, QSize *size, const QSize &requestedSize) override
    {
        QSize canvas = !requestedSize.isEmpty() ? requestedSize : QSize(1280, 720);
        if (canvas.width() > 4096 || canvas.height() > 4096)
            canvas.scale(4096, 4096, Qt::KeepAspectRatio);
        if (size)
            *size = canvas;

        QImage layer(canvas, QImage::Format_ARGB32_Premultiplied);
        layer.fill(Qt::transparent);
        QPainter painter(&layer);
        const QByteArray payload = QByteArray::fromBase64(id.toLatin1(), QByteArray::Base64UrlEncoding);
        const auto entries = QJsonDocument::fromJson(payload).array();
        QStringList captions;
        for (const auto &entry : entries)
            captions.append(entry.toString());
        SubtitleRender::paint(painter, QRectF(QPointF(), QSizeF(canvas)), captions);
        painter.end();
        return layer;
    }
};

}

QVariantList SubtitleRender::clipsInTrackOrder(const QVariantList &tracks, const QVariantList &clips)
{
    QStringList trackIds;
    QHash<QString, QVariantList> byTrack;
    for (const QVariant &entry : tracks) {
        const auto track = entry.toMap();
        if (track.value("kind").toString() != "subtitle" || !track.value("outputEnabled", true).toBool())
            continue;
        const QString id = track.value("id").toString();
        trackIds.append(id);
        byTrack.insert(id, {});
    }
    for (const QVariant &entry : clips) {
        const auto index = byTrack.find(entry.toMap().value("trackId").toString());
        if (index != byTrack.end())
            index.value().append(entry);
    }

    QVariantList ordered;
    for (const QString &id : trackIds)
        ordered.append(byTrack.value(id));
    return ordered;
}

QStringList SubtitleRender::textsAt(const QVariantList &clips, qint64 positionUs)
{
    QStringList captions;
    for (auto it = clips.crbegin(); it != clips.crend(); ++it) {
        const QVariantMap clip = it->toMap();
        if (positionUs < clip.value("inUs").toLongLong() || positionUs >= clip.value("outUs").toLongLong())
            continue;
        const QString text = QuranText::clipText(clip);
        if (!text.isEmpty())
            captions.append(text);
    }
    return captions;
}

void SubtitleRender::composeFrame(QImage &canvas, const QImage &picture, const QColor &background,
                                  const QStringList &captions)
{
    canvas.fill(background);
    QPainter painter(&canvas);
    if (!picture.isNull()) {
        QRect target(QPoint(), picture.size().scaled(canvas.size(), Qt::KeepAspectRatio));
        target.moveCenter(canvas.rect().center());
        painter.setRenderHint(QPainter::SmoothPixmapTransform);
        painter.drawImage(target, picture);
    }
    paint(painter, QRectF(canvas.rect()), captions);
}

QUrl SubtitleRender::previewSource(const QStringList &captions)
{
    if (captions.isEmpty())
        return {};
    const QByteArray payload = QJsonDocument(QJsonArray::fromStringList(captions)).toJson(QJsonDocument::Compact);
    const QByteArray id = payload.toBase64(QByteArray::Base64UrlEncoding | QByteArray::OmitTrailingEquals);
    return QUrl::fromEncoded("image://subtitles/" + id);
}

void SubtitleRender::installImageProvider(QQmlEngine &engine)
{
    engine.addImageProvider("subtitles", new SubtitleImages);
}
