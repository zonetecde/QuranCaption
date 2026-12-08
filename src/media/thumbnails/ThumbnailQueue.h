#pragma once

#include <QObject>
#include <QQueue>
#include <QSet>
#include <QTimer>
#include <QUrl>
#include <QVariant>

#include <functional>
#include <memory>

class QImage;
class QMediaPlayer;
class QQmlEngine;
class QVideoFrame;
struct ThumbnailImages;

/** Owns the video decoder and project-scoped queue for source thumbnails. */
class ThumbnailQueue : public QObject
{
public:
    /** Creates the private decoder and reports completed requests to the UI owner. */
    ThumbnailQueue(std::function<void()> changed, QObject *parent);
    /** Installs the current image cache in the supplied engine. */
    void installImageProvider(QQmlEngine &engine);
    /** Queues uncached source timestamps in microseconds. */
    void request(const QString &assetId, const QUrl &source, qint64 durationUs, const QVariantList &timesUs);
    /** Returns the image provider URL for an available preview. */
    QUrl thumbnail(const QString &assetId, qint64 sourceUs) const;
    /** Drops pending work and shows images only from the new project. */
    void reset(const QString &projectId);

private:
    struct Thumbnail {
        QString key;
        QUrl source;
        qint64 positionMs = 0;
        bool retriedBoundary = false;
    };

    /** Forms the project-scoped cache key used for decoding and image lookups. */
    QString thumbnailKey(const QString &assetId, qint64 sourceUs) const;
    /** Loads the next requested frame when the video decoder is free. */
    void startThumbnail();
    /** Seeks the independent player to the active frame request. */
    void seekThumbnail();
    /** Accepts a frame covering the requested source timestamp. */
    void receiveThumbnail(const QVideoFrame &frame);
    /** Completes the active frame request and advances the queue. */
    void finishThumbnail(const QImage &image);

    std::function<void()> m_changed;
    std::shared_ptr<ThumbnailImages> m_images;
    QMediaPlayer *m_video;
    QString m_projectId;
    QTimer m_videoTimeout;
    QQueue<Thumbnail> m_thumbnails;
    QSet<QString> m_pendingThumbnails;
    Thumbnail m_thumbnail;
    bool m_seeking = false;
};
