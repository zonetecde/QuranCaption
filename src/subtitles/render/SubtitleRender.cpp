#include "SubtitleRender.h"
#include "subtitles/corpus/QuranText.h"

#include <QFont>
#include <QHash>
#include <QImage>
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
        const QString text = QString::fromUtf8(QByteArray::fromBase64(id.toLatin1(), QByteArray::Base64UrlEncoding));
        SubtitleRender::paint(painter, QRectF(QPointF(), QSizeF(canvas)), text);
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

QString SubtitleRender::textAt(const QVariantList &clips, qint64 positionUs)
{
    for (auto it = clips.crbegin(); it != clips.crend(); ++it) {
        const QVariantMap clip = it->toMap();
        if (positionUs < clip.value("inUs").toLongLong() || positionUs >= clip.value("outUs").toLongLong())
            continue;
        if (!clip.value("content").toMap().isEmpty())
            return QuranText::clipText(clip);
    }
    return {};
}

void SubtitleRender::paint(QPainter &painter, const QRectF &canvas, const QString &text)
{
    if (text.isEmpty() || canvas.isEmpty())
        return;

    QFont font;
    font.setPixelSize(qMax(1, qRound(canvas.height() * 0.05)));
    const qreal padding = font.pixelSize() / 3.0;
    const qreal side = canvas.width() * 0.08 + padding;
    const qreal bottom = canvas.height() * 0.08 + padding;
    const QRectF area = canvas.adjusted(side, bottom, -side, -bottom);
    if (area.isEmpty())
        return;

    constexpr int flags = Qt::AlignBottom | Qt::AlignHCenter | Qt::TextWordWrap;
    painter.save();
    painter.setRenderHint(QPainter::TextAntialiasing);
    painter.setFont(font);
    painter.setClipRect(canvas, Qt::IntersectClip);
    const QRectF bounds = painter.boundingRect(area, flags, text).intersected(area);
    painter.fillRect(bounds.adjusted(-padding, -padding, padding, padding), QColor(0, 0, 0, 205));
    painter.setPen(Qt::white);
    painter.drawText(area, flags, text);
    painter.restore();
}

void SubtitleRender::composeFrame(QImage &canvas, const QImage &picture, const QColor &background, const QString &text)
{
    canvas.fill(background);
    QPainter painter(&canvas);
    if (!picture.isNull()) {
        QRect target(QPoint(), picture.size().scaled(canvas.size(), Qt::KeepAspectRatio));
        target.moveCenter(canvas.rect().center());
        painter.setRenderHint(QPainter::SmoothPixmapTransform);
        painter.drawImage(target, picture);
    }
    paint(painter, QRectF(canvas.rect()), text);
}

QUrl SubtitleRender::previewSource(const QString &text)
{
    if (text.isEmpty())
        return {};
    const QByteArray id = text.toUtf8().toBase64(QByteArray::Base64UrlEncoding | QByteArray::OmitTrailingEquals);
    return QUrl::fromEncoded("image://subtitles/" + id);
}

void SubtitleRender::installImageProvider(QQmlEngine &engine)
{
    engine.addImageProvider("subtitles", new SubtitleImages);
}
