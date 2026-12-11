#include "WaveformExtractor.h"

#include <QAudioDecoder>

#include <cmath>
#include <utility>

namespace {
constexpr int decoderTimeoutMs = 8000;
}

WaveformExtractor::WaveformExtractor(std::function<void()> changed, QObject *parent)
    : QObject(parent), m_changed(std::move(changed)), m_audio(new QAudioDecoder(this))
{
    connect(m_audio, &QAudioDecoder::bufferReady, this, &WaveformExtractor::receiveAudio);
    connect(m_audio, &QAudioDecoder::finished, this, [this] { finishWaveform(true); }, Qt::QueuedConnection);
    connect(m_audio, qOverload<QAudioDecoder::Error>(&QAudioDecoder::error), this, [this] { finishWaveform(false); },
            Qt::QueuedConnection);

    m_audioTimeout.setSingleShot(true);
    connect(&m_audioTimeout, &QTimer::timeout, this, [this] { finishWaveform(false); });
}

bool WaveformExtractor::contains(const QString &assetId) const
{
    return m_waveformCache.contains(assetId) || m_pendingWaveforms.contains(assetId);
}

void WaveformExtractor::request(const QString &assetId, const QUrl &source, qint64 durationUs)
{
    m_waveforms.enqueue({assetId, source, durationUs});
    m_pendingWaveforms.insert(assetId);
    QTimer::singleShot(0, this, &WaveformExtractor::startWaveform);
}

void WaveformExtractor::reset()
{
    m_audioTimeout.stop();
    m_waveform = {};
    m_audio->stop();
    m_waveforms.clear();
    m_pendingWaveforms.clear();
    m_waveformCache.clear();
    m_peaks.clear();
}

QVariantList WaveformExtractor::waveform(const QString &assetId) const
{
    const auto *peaks = m_waveformCache.object(assetId);
    return peaks ? *peaks : QVariantList();
}

void WaveformExtractor::startWaveform()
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

void WaveformExtractor::receiveAudio()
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

void WaveformExtractor::finishWaveform(bool complete)
{
    if (m_waveform.assetId.isEmpty())
        return;
    const QString id = m_waveform.assetId;
    m_waveform = {};
    m_audioTimeout.stop();
    m_audio->stop();
    if (complete && m_audioEndUs > 0) {
        auto *result = new QVariantList;
        result->reserve(m_peaks.size());
        for (const float peak : std::as_const(m_peaks))
            result->append(peak);
        m_waveformCache.insert(id, result);
    }
    m_pendingWaveforms.remove(id);
    m_peaks.clear();
    m_changed();
    QTimer::singleShot(0, this, &WaveformExtractor::startWaveform);
}
