#pragma once

#include <QObject>
#include <QUrl>
#include <QVariant>

class ProjectStore;
class QQmlEngine;
class ThumbnailQueue;
class WaveformExtractor;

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
    /** Discards queued work and cached data when switching projects. */
    void resetForProject();
    /** Returns a source track duration from the active manifest. */
    qint64 streamDuration(const QString &assetId, const QString &kind) const;
    /** Updates the revision observed by QML bindings. */
    void notifyChanged();

    ProjectStore &m_store;
    ThumbnailQueue *m_thumbnails;
    WaveformExtractor *m_waveforms;
    QString m_projectId;
    int m_revision = 0;
};
