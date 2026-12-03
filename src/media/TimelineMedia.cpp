#include "TimelineMedia.h"
#include "project/ProjectStore.h"

#include <QAudioDecoder>
#include <QImage>
#include <QMediaPlayer>
#include <QMutex>
#include <QQmlEngine>
#include <QQuickImageProvider>
#include <QVideoFrame>
#include <QVideoSink>

#include <cmath>
#include <limits>
#include <utility>

struct TimelineMediaImages {
    QMutex mutex;
    QCache<QString, QImage> frames{512};
};

namespace {

constexpr auto providerName = "timeline-thumbnails";
constexpr int maxPendingThumbnails = 512;
constexpr int decoderTimeoutMs = 8000;

class ThumbnailProvider : public QQuickImageProvider
{
public:
    /** Keeps cached frames available while QML is loading its images. */
    explicit ThumbnailProvider(std::shared_ptr<TimelineMediaImages> images)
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
    std::shared_ptr<TimelineMediaImages> m_images;
};

}

TimelineMedia::TimelineMedia(ProjectStore &store, QObject *parent)
    : QObject(parent), m_store(store), m_images(std::make_shared<TimelineMediaImages>()),
      m_video(new QMediaPlayer(this)), m_audio(new QAudioDecoder(this))
{
    auto *videoSink = new QVideoSink(m_video);
    m_video->setVideoSink(videoSink);
    connect(&store, &ProjectStore::currentProjectChanged, this, &TimelineMedia::resetForProject);
    connect(videoSink, &QVideoSink::videoFrameChanged, this, &TimelineMedia::receiveThumbnail, Qt::QueuedConnection);
    connect(m_video, &QMediaPlayer::mediaStatusChanged, this, [this](QMediaPlayer::MediaStatus status) {
        if (status == QMediaPlayer::LoadedMedia)
            seekThumbnail();
        else if (status == QMediaPlayer::InvalidMedia)
            finishThumbnail({});
    }, Qt::QueuedConnection);
    connect(m_video, &QMediaPlayer::errorOccurred, this, [this] { finishThumbnail({}); }, Qt::QueuedConnection);
    connect(m_audio, &QAudioDecoder::bufferReady, this, &TimelineMedia::receiveAudio);
    connect(m_audio, &QAudioDecoder::finished, this, [this] { finishWaveform(true); }, Qt::QueuedConnection);
    connect(m_audio, qOverload<QAudioDecoder::Error>(&QAudioDecoder::error), this, [this] { finishWaveform(false); },
            Qt::QueuedConnection);
    m_videoTimeout.setSingleShot(true);
    m_audioTimeout.setSingleShot(true);
    connect(&m_videoTimeout, &QTimer::timeout, this, [this] { finishThumbnail({}); });
    connect(&m_audioTimeout, &QTimer::timeout, this, [this] { finishWaveform(false); });
    resetForProject();
}

void TimelineMedia::installImageProvider(QQmlEngine &engine)
{
    engine.addImageProvider(providerName, new ThumbnailProvider(m_images));
}

void TimelineMedia::requestThumbnails(const QString &assetId, const QVariantList &timesUs)
{
    const qint64 durationUs = streamDuration(assetId, QStringLiteral("video"));
    const QUrl source = m_store.assetUrl(assetId);
    if (m_projectId.isEmpty() || durationUs <= 0 || source.isEmpty())
        return;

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
    QTimer::singleShot(0, this, &TimelineMedia::startThumbnail);
}

QUrl TimelineMedia::thumbnail(const QString &assetId, qint64 sourceUs) const
{
    const QString key = thumbnailKey(assetId, sourceUs);
    const QMutexLocker lock(&m_images->mutex);
    const auto *image = m_images->frames.object(key);
    return image && !image->isNull() ? QUrl(QStringLiteral("image://") + providerName + '/' + key) : QUrl();
}

void TimelineMedia::requestWaveform(const QString &assetId)
{
    if (m_projectId.isEmpty() || m_waveformCache.contains(assetId) || m_pendingWaveforms.contains(assetId))
        return;
    const qint64 durationUs = streamDuration(assetId, QStringLiteral("audio"));
    const QUrl source = m_store.assetUrl(assetId);
    if (durationUs <= 0 || source.isEmpty())
        return;
    m_waveforms.enqueue({assetId, source, durationUs});
    m_pendingWaveforms.insert(assetId);
    QTimer::singleShot(0, this, &TimelineMedia::startWaveform);
}

QVariantList TimelineMedia::waveform(const QString &assetId) const
{
    const auto *peaks = m_waveformCache.object(assetId);
    return peaks ? *peaks : QVariantList();
}

void TimelineMedia::resetForProject()
{
    const QString id = m_store.currentProject().value("id").toString();
    if (id == m_projectId)
        return;
    m_projectId = id;
    m_videoTimeout.stop();
    m_audioTimeout.stop();
    m_thumbnail = {};
    m_waveform = {};
    m_seeking = false;
    m_video->setSource({});
    m_audio->stop();
    m_thumbnails.clear();
    m_waveforms.clear();
    m_pendingThumbnails.clear();
    m_pendingWaveforms.clear();
    m_waveformCache.clear();
    m_peaks.clear();
    {
        const QMutexLocker lock(&m_images->mutex);
        m_images->frames.clear();
    }
    notifyChanged();
}

qint64 TimelineMedia::streamDuration(const QString &assetId, const QString &kind) const
{
    const auto assets = m_store.currentProject().value("assets").toList();
    for (const QVariant &entry : assets) {
        const auto asset = entry.toMap();
        if (asset.value("id").toString() != assetId)
            continue;
        const auto streams = asset.value("streams").toList();
        for (const QVariant &streamEntry : streams) {
            const auto stream = streamEntry.toMap();
            if (stream.value("kind").toString() == kind)
                return stream.value("durationUs").toLongLong();
        }
        break;
    }
    return 0;
}

QString TimelineMedia::thumbnailKey(const QString &assetId, qint64 sourceUs) const
{
    return m_projectId + '/' + assetId + '/' + QString::number(sourceUs / 1000);
}

void TimelineMedia::startThumbnail()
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

void TimelineMedia::seekThumbnail()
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

void TimelineMedia::receiveThumbnail(const QVideoFrame &frame)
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

void TimelineMedia::finishThumbnail(const QImage &image)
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
    notifyChanged();
    QTimer::singleShot(0, this, &TimelineMedia::startThumbnail);
}

void TimelineMedia::startWaveform()
{
    if (!m_waveform.assetId.isEmpty() || m_waveforms.isEmpty())
        return;
    m_waveform = m_waveforms.dequeue();
    m_peaks.fill(0, qBound(32LL, m_waveform.durationUs / 16000, 4096LL));
    m_audioEndUs = 0;
    m_audioTimeout.start(decoderTimeoutMs);
    m_audio->setSource(m_waveform.source);
    m_audio->start();
}

void TimelineMedia::receiveAudio()
{
    if (m_waveform.assetId.isEmpty())
        return;
    const QAudioBuffer buffer = m_audio->read();
    const QAudioFormat format = buffer.format();
    if (!buffer.isValid() || !format.isValid() || buffer.frameCount() == 0)
        return;
    m_audioTimeout.start(decoderTimeoutMs);

    const qint64 startUs = buffer.startTime() >= 0 ? buffer.startTime() : m_audioEndUs;
    m_audioEndUs = startUs + buffer.duration();
    const double binsPerUs = double(m_peaks.size()) / double(m_waveform.durationUs);
    const double firstBin = double(startUs) * binsPerUs;
    const double binsPerFrame = (1000000.0 / format.sampleRate()) * binsPerUs;
    const char *samples = buffer.constData<char>();
    for (qsizetype frame = 0; frame < buffer.frameCount(); ++frame) {
        const double current = firstBin + double(frame) * binsPerFrame;
        if (current >= double(m_peaks.size()))
            break;
        const auto bin = qMax<qsizetype>(0, qsizetype(current));
        for (int channel = 0; channel < format.channelCount(); ++channel) {
            const float amplitude = std::abs(format.normalizedSampleValue(samples));
            m_peaks[bin] = qMin(1.0f, qMax(m_peaks[bin], amplitude));
            samples += format.bytesPerSample();
        }
    }
}

void TimelineMedia::finishWaveform(bool complete)
{
    if (m_waveform.assetId.isEmpty())
        return;
    const QString id = m_waveform.assetId;
    m_waveform = {};
    m_audioTimeout.stop();
    m_audio->stop();
    auto *result = new QVariantList;
    if (complete && m_audioEndUs > 0) {
        result->reserve(m_peaks.size());
        for (const float peak : std::as_const(m_peaks))
            result->append(peak);
    }
    m_waveformCache.insert(id, result);
    m_pendingWaveforms.remove(id);
    m_peaks.clear();
    notifyChanged();
    QTimer::singleShot(0, this, &TimelineMedia::startWaveform);
}

void TimelineMedia::notifyChanged()
{
    m_revision = m_revision == std::numeric_limits<int>::max() ? 0 : m_revision + 1;
    emit changed();
}
