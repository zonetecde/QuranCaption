#pragma once

#include <QAudioDecoder>
#include <QEventLoop>
#include <QUrl>
#include <atomic>
#include <memory>

class Mp4AudioMix;
class QPlatformAudioResampler;

/** Pulls one source on demand, retaining the packet that straddles a composition boundary. */
class PcmReader
{
public:
    /** Opens the private source in the mixer's PCM format. */
    PcmReader(const QUrl &url, const QAudioFormat &format);
    /** Releases the source converter on the decoding thread. */
    ~PcmReader();
    /** Feeds the next usable samples or fails on an uncovered interval, cancellation, or decoder failure. */
    bool fill(Mp4AudioMix &mix, qsizetype input, const std::atomic_bool &canceled);

    QAudioDecoder decoder;
    qint64 nextSourceUs = -1;

private:
    /** Converts native packets outside the decoder, which may initially produce zero output frames. */
    bool convert(const QAudioBuffer &packet);
    /** Flushes delayed samples and accounts for MP3 encoder padding in the timeline duration. */
    void finishConversion();
    QAudioFormat m_output;
    QAudioFormat m_native;
    std::unique_ptr<QPlatformAudioResampler> m_resampler;
    QEventLoop m_wait;
    QAudioBuffer m_last;
    bool m_finished = false;
    bool m_flushed = false;
};
