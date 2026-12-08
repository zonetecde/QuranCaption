#pragma once

#include <QCache>
#include <QObject>
#include <QQueue>
#include <QSet>
#include <QTimer>
#include <QUrl>
#include <QVariant>

#include <functional>

class QAudioDecoder;

/** Owns the audio decoder and the cache of peaks for timeline clips. */
class WaveformExtractor : public QObject
{
public:
    /** Creates the decoder and reports an updated waveform to the UI owner. */
    WaveformExtractor(std::function<void()> changed, QObject *parent);
    /** Reports whether the given asset is queued, active or cached. */
    bool contains(const QString &assetId) const;
    /** Schedules peak extraction for the source audio. */
    void request(const QString &assetId, const QUrl &source, qint64 durationUs);
    /** Returns normalized peak magnitudes in time order. */
    QVariantList waveform(const QString &assetId) const;
    /** Stops audio decoding and clears the project cache. */
    void reset();

private:
    struct Waveform {
        QString assetId;
        QUrl source;
        qint64 durationUs = 0;
    };

    /** Starts decoding the next requested audio source. */
    void startWaveform();
    /** Accumulates peak amplitudes from the latest decoded audio buffer. */
    void receiveAudio();
    /** Publishes or discards the active waveform and advances the queue. */
    void finishWaveform(bool ready);

    std::function<void()> m_changed;
    QAudioDecoder *m_audio;
    QTimer m_audioTimeout;
    QQueue<Waveform> m_waveforms;
    QSet<QString> m_pendingWaveforms;
    QCache<QString, QVariantList> m_waveformCache{32};
    Waveform m_waveform;
    QList<float> m_peaks;
    qint64 m_audioEndUs = 0;
};
