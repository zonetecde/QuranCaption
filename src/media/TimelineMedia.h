#pragma once

#include <QCache>
#include <QObject>
#include <QQueue>
#include <QSet>
#include <QTimer>
#include <QUrl>
#include <QVariant>

#include <memory>

class ProjectStore;
class QAudioDecoder;
class QImage;
class QMediaPlayer;
class QQmlEngine;
class QVideoFrame;
class TimelineMediaImages;

/** Caches source thumbnails and audio peaks independently of the program monitor. */
class TimelineMedia : public QObject
{
    Q_OBJECT
    Q_PROPERTY(int revision READ revision NOTIFY changed)

public:
    /** Creates decoders and follows the project selected in the editor. */
    explicit TimelineMedia(ProjectStore &store, QObject *parent = nullptr);
    /** Shares cached images with a new QML engine, including after hot reload. */
    void installImageProvider(QQmlEngine &engine);
    /** Returns the generation of preview data available to views. */
    int revision() const { return m_revision; }

    /** Queues missing source timestamps in microseconds for this video asset. */
    Q_INVOKABLE void requestThumbnails(const QString &assetId, const QVariantList &timesUs);
    /** Returns an image provider URL when the requested frame has been cached. */
    Q_INVOKABLE QUrl thumbnail(const QString &assetId, qint64 sourceUs) const;
    /** Queues audio peak extraction for an asset that has an audio stream. */
    Q_INVOKABLE void requestWaveform(const QString &assetId);
    /** Returns normalized peak magnitudes in uniform bins across the audio stream. */
    Q_INVOKABLE QVariantList waveform(const QString &assetId) const;

signals:
    /** Notifies views when previews are ready or the active project changes. */
    void changed();

private:
    struct Thumbnail {
        QString key;
        QUrl source;
        qint64 positionMs = 0;
        bool retriedBoundary = false;
    };

    struct Waveform {
        QString assetId;
        QUrl source;
        qint64 durationUs = 0;
    };

    /** Discards queued work and cached data when switching projects. */
    void resetForProject();
    /** Returns a source track duration from the active manifest. */
    qint64 streamDuration(const QString &assetId, const QString &kind) const;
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

    /** Starts decoding the next requested audio source. */
    void startWaveform();
    /** Accumulates peak amplitudes from the latest decoded audio buffer. */
    void receiveAudio();
    /** Publishes or discards the active waveform and advances the queue. */
    void finishWaveform(bool complete);
    /** Updates the revision observed by QML bindings. */
    void notifyChanged();

    ProjectStore &m_store;
    std::shared_ptr<TimelineMediaImages> m_images;
    QMediaPlayer *m_video;
    QAudioDecoder *m_audio;
    QString m_projectId;
    QTimer m_videoTimeout;
    QTimer m_audioTimeout;
    QQueue<Thumbnail> m_thumbnails;
    QQueue<Waveform> m_waveforms;
    QSet<QString> m_pendingThumbnails;
    QSet<QString> m_pendingWaveforms;
    QCache<QString, QVariantList> m_waveformCache{32};
    Thumbnail m_thumbnail;
    Waveform m_waveform;
    QList<float> m_peaks;
    qint64 m_audioEndUs = 0;
    bool m_seeking = false;
    int m_revision = 0;
};
