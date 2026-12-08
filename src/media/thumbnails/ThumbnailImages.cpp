#include "ThumbnailImages.h"

#include <QQmlEngine>
#include <QQuickImageProvider>

#include <utility>

namespace {

constexpr auto providerName = "timeline-thumbnails";

class ThumbnailProvider : public QQuickImageProvider
{
public:
    /** Keeps cached frames available while QML is loading its images. */
    explicit ThumbnailProvider(std::shared_ptr<ThumbnailImages> images)
        : QQuickImageProvider(Image), m_images(std::move(images)) {}

    /** Copies a cached frame under lock for the QML image loader. */
    QImage requestImage(const QString &id, QSize *size, const QSize &requestedSize) override
    {
        QImage image;
        {
            const QMutexLocker lock(&m_images->mutex);
            if (const auto *cached = m_images->frames.object(id))
                image = *cached;
        }
        if (size)
            *size = image.size();
        return requestedSize.isValid() && !image.isNull()
            ? image.scaled(requestedSize, Qt::KeepAspectRatio, Qt::SmoothTransformation) : image;
    }

private:
    std::shared_ptr<ThumbnailImages> m_images;
};

}

void ThumbnailImages::install(QQmlEngine &engine, const std::shared_ptr<ThumbnailImages> &images)
{
    engine.addImageProvider(providerName, new ThumbnailProvider(images));
}

QUrl ThumbnailImages::url(const QString &key)
{
    const QMutexLocker lock(&mutex);
    const auto *image = frames.object(key);
    return image && !image->isNull() ? QUrl(QStringLiteral("image://") + providerName + '/' + key) : QUrl();
}
