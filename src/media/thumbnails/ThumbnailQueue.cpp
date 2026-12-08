#include "ThumbnailQueue.h"
#include "ThumbnailImages.h"

#include <QMediaPlayer>
#include <QVideoFrame>
#include <QVideoSink>

#include <utility>

namespace {
constexpr int maxPendingThumbnails = 512;
constexpr int decoderTimeoutMs = 8000;
}

ThumbnailQueue::ThumbnailQueue(std::function<void()> changed, QObject *parent)
    : QObject(parent), m_changed(std::move(changed)), m_images(std::make_shared<ThumbnailImages>()),
      m_video(new QMediaPlayer(this))
{
    auto *videoSink = new QVideoSink(m_video);
    m_video->setVideoSink(videoSink);
    connect(videoSink, &QVideoSink::videoFrameChanged, this, &ThumbnailQueue::receiveThumbnail, Qt::QueuedConnection);
    connect(m_video, &QMediaPlayer::mediaStatusChanged, this, [this](QMediaPlayer::MediaStatus status) {
        if (status == QMediaPlayer::LoadedMedia)
            seekThumbnail();
        else if (status == QMediaPlayer::InvalidMedia)
            finishThumbnail({});
    }, Qt::QueuedConnection);
    connect(m_video, &QMediaPlayer::errorOccurred, this, [this] { finishThumbnail({}); }, Qt::QueuedConnection);

    m_videoTimeout.setSingleShot(true);
    connect(&m_videoTimeout, &QTimer::timeout, this, [this] { finishThumbnail({}); });
}

void ThumbnailQueue::installImageProvider(QQmlEngine &engine)
{
    ThumbnailImages::install(engine, m_images);
}

QUrl ThumbnailQueue::thumbnail(const QString &assetId, qint64 sourceUs) const
{
    return m_images->url(thumbnailKey(assetId, sourceUs));
}

void ThumbnailQueue::request(const QString &assetId, const QUrl &source, qint64 durationUs, const QVariantList &timesUs)
{
    for (const QVariant &entry : timesUs) {
        if (m_pendingThumbnails.size() >= maxPendingThumbnails)
            break;
        bool isNumber = false;
        const qint64 timeUs = entry.toLongLong(&isNumber);
        if (!isNumber || timeUs < 0 || timeUs >= durationUs)
            continue;
        const QString key = thumbnailKey(assetId, timeUs);
        const QMutexLocker lock(&m_images->mutex);
        if (m_images->frames.contains(key) || m_pendingThumbnails.contains(key))
            continue;
        m_thumbnails.enqueue({key, source, timeUs / 1000});
        m_pendingThumbnails.insert(key);
    }
    QTimer::singleShot(0, this, &ThumbnailQueue::startThumbnail);
}

void ThumbnailQueue::reset(const QString &projectId)
{
    m_projectId = projectId;
    m_videoTimeout.stop();
    m_thumbnail = {};
    m_seeking = false;
    m_video->setSource({});
    m_thumbnails.clear();
    m_pendingThumbnails.clear();
    const QMutexLocker lock(&m_images->mutex);
    m_images->frames.clear();
}

QString ThumbnailQueue::thumbnailKey(const QString &assetId, qint64 sourceUs) const
{
    return m_projectId + '/' + assetId + '/' + QString::number(sourceUs / 1000);
}

void ThumbnailQueue::startThumbnail()
{
    if (!m_thumbnail.key.isEmpty() || m_thumbnails.isEmpty())
        return;
    m_thumbnail = m_thumbnails.dequeue();
    m_videoTimeout.start(decoderTimeoutMs);
    if (m_video->source() != m_thumbnail.source || m_video->mediaStatus() == QMediaPlayer::InvalidMedia) {
        m_video->setSource({});
        m_video->setSource(m_thumbnail.source);
        return;
    }
    seekThumbnail();
}

void ThumbnailQueue::seekThumbnail()
{
    if (m_thumbnail.key.isEmpty() || m_seeking || m_video->source() != m_thumbnail.source
        || m_video->mediaStatus() == QMediaPlayer::LoadingMedia)
        return;
    if (!m_video->hasVideo()) {
        finishThumbnail({});
        return;
    }
    m_seeking = true;
    if (m_video->activeAudioTrack() >= 0)
        m_video->setActiveAudioTrack(-1);
    if (m_video->activeSubtitleTrack() >= 0)
        m_video->setActiveSubtitleTrack(-1);
    m_video->setPosition(m_thumbnail.positionMs);
    m_video->pause();
}

void ThumbnailQueue::receiveThumbnail(const QVideoFrame &frame)
{
    if (!m_seeking || !frame.isValid())
        return;
    const qint64 targetUs = m_thumbnail.positionMs * 1000;
    if (frame.startTime() > targetUs + 1000)
        return;
    if (frame.startTime() >= 0 && frame.endTime() > frame.startTime() && frame.endTime() <= targetUs) {
        // A paused seek can return the preceding frame at its exclusive end.
        if (frame.endTime() == targetUs && !m_thumbnail.retriedBoundary
            && m_thumbnail.positionMs + 1 < m_video->duration()) {
            m_thumbnail.retriedBoundary = true;
            m_video->setPosition(m_thumbnail.positionMs + 1);
        }
        return;
    }
    const QImage image = frame.toImage();
    if (!image.isNull())
        finishThumbnail(image.scaled(160, 90, Qt::KeepAspectRatio, Qt::SmoothTransformation));
}

void ThumbnailQueue::finishThumbnail(const QImage &image)
{
    if (m_thumbnail.key.isEmpty())
        return;
    m_videoTimeout.stop();
    m_seeking = false;
    m_pendingThumbnails.remove(m_thumbnail.key);
    {
        const QMutexLocker lock(&m_images->mutex);
        m_images->frames.insert(m_thumbnail.key, new QImage(image));
    }
    m_thumbnail = {};
    m_changed();
    QTimer::singleShot(0, this, &ThumbnailQueue::startThumbnail);
}
