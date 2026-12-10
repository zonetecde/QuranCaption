#include "PcmReader.h"
#include "export/audio/Mp4AudioMix.h"

#include <QElapsedTimer>
#include <QTimer>
#include <QtMultimedia/private/qplatformaudioresampler_p.h>
#include <QtMultimedia/private/qplatformmediaintegration_p.h>

PcmReader::PcmReader(const QUrl &url, const QAudioFormat &format)
    : m_output(format)
{
    QObject::connect(&decoder, &QAudioDecoder::bufferReady, &m_wait, &QEventLoop::quit);
    QObject::connect(&decoder, &QAudioDecoder::finished, &m_wait, [this] {
        m_finished = true;
        m_wait.quit();
    });
    QObject::connect(&decoder, qOverload<QAudioDecoder::Error>(&QAudioDecoder::error), &m_wait, &QEventLoop::quit);
    decoder.setSource(url);
    decoder.start();
}

PcmReader::~PcmReader() = default;

bool PcmReader::convert(const QAudioBuffer &packet)
{
    if (!packet.isValid())
        return false;
    if (!m_resampler) {
        m_native = packet.format();
        auto converter = QPlatformMediaIntegration::instance()->createAudioResampler(m_native, m_output);
        if (!converter)
            return false;
        m_resampler = std::move(converter.value());
    }
    if (packet.format() != m_native)
        return false;
    m_last = m_resampler->resample(packet.constData<char>(), packet.byteCount());
    return true;
}

void PcmReader::finishConversion()
{
    m_flushed = true;
    if (!m_resampler)
        return;
    // At EOF the MP3 container can include up to two coded frames of encoder delay and padding.
    const int padding = decoder.source().path().endsWith(".mp3", Qt::CaseInsensitive) ? 2 * 1152 : 0;
    const int frames = padding + m_native.framesForDuration(2000);
    const char zero = m_native.sampleFormat() == QAudioFormat::UInt8 ? char(128) : 0;
    const QByteArray silence(m_native.bytesForFrames(frames), zero);
    m_last = m_resampler->resample(silence.constData(), silence.size());
}

bool PcmReader::fill(Mp4AudioMix &mix, qsizetype input, const std::atomic_bool &canceled)
{
    QString detail;
    if (m_last.isValid() && !mix.append(input, m_last, detail))
        return false;
    QTimer poll;
    QObject::connect(&poll, &QTimer::timeout, &m_wait, &QEventLoop::quit);
    poll.start(100);
    QElapsedTimer idle;
    idle.start();
    while (mix.needsInput(input)) {
        if (canceled || decoder.error() != QAudioDecoder::NoError || idle.elapsed() > 20000)
            return false;
        if (decoder.bufferAvailable()) {
            if (!convert(decoder.read()))
                return false;
            idle.restart();
        } else if (m_finished && !m_flushed) {
            finishConversion();
        } else if (m_finished) {
            return mix.append(input, {}, detail) && mix.receivedAll(input);
        } else {
            m_wait.exec();
            continue;
        }
        if (m_last.isValid() && !mix.append(input, m_last, detail))
            return false;
    }
    return true;
}
