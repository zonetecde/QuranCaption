#include "Mp4AudioMix.h"

#include <QByteArray>
#include <QString>
#include <QVector>

#include <algorithm>
#include <utility>

namespace {

constexpr int sampleRate = 48000;
constexpr int pendingBytes = 4 * 1024 * 1024;

}

QAudioFormat Mp4AudioMix::format()
{
    QAudioFormat pcm;
    pcm.setSampleRate(sampleRate);
    pcm.setChannelConfig(QAudioFormat::ChannelConfigStereo);
    pcm.setSampleFormat(QAudioFormat::Float);
    return pcm;
}

void Mp4AudioMix::begin(qint64 inUs, qint64 outUs, const QList<qint64> &sourceOffsets)
{
    const double samplesPerUs = m_pcm.sampleRate() / 1000000.0;
    m_beginSample = qRound64(inUs * samplesPerUs);
    m_frameCount = qRound64(outUs * samplesPerUs) - m_beginSample;
    m_endUs = outUs;
    m_mixed = 0;
    m_queuedBytes = 0;
    m_tracks.clear();
    for (const qint64 source : sourceOffsets)
        m_tracks.append(Track{qRound64(source * samplesPerUs)});
}

bool Mp4AudioMix::append(qsizetype input, const QAudioBuffer &buffer, QString &error)
{
    auto &track = m_tracks[input];
    if (track.received == m_frameCount)
        return true;
    const QAudioFormat &pcm = m_pcm;
    qint64 skip = 0;
    qint64 silence = 0;
    qint64 take = m_frameCount - track.received;
    if (buffer.isValid()) {
        if (buffer.format() != pcm) {
            error = QStringLiteral("PCM conversion did not use the project format.");
            return false;
        }

        const qint64 next = track.firstSample + track.received;
        const qint64 start = qRound64(buffer.startTime() * (pcm.sampleRate() / 1000000.0));
        const int frames = buffer.frameCount();
        if (start + frames <= next)
            return true;
        // A delayed or discontinuous stream leaves an empty interval before this packet.
        if (start > next + 1)
            silence = qMin(start - next, take);
        skip = qMax(0LL, next - start);
        take = qMin(frames - skip, take - silence);
    } else if (track.received == 0 || take > pcm.sampleRate() / 200) {
        // Qt does not flush its resampler at EOF. Larger tails still fail the caller's coverage check.
        return true;
    } else {
        silence = take;
        take = 0;
    }
    const int stride = pcm.bytesPerFrame();
    const qint64 bytes = take * stride;
    if (m_queuedBytes + bytes > pendingBytes) {
        error = QStringLiteral("Audio mixer input queue is full.");
        return false;
    }

    if (silence > 0)
        track.buffers.enqueue({{}, silence});
    if (take > 0) {
        const QByteArray samples(buffer.constData<char>() + skip * stride, bytes);
        track.buffers.enqueue({QAudioBuffer(samples, pcm), take});
        m_queuedBytes += bytes;
    }
    track.received += silence + take;
    return true;
}

QAudioBuffer Mp4AudioMix::take(int frameLimit)
{
    qint64 count = qMin(qint64(frameLimit), m_frameCount - m_mixed);
    for (const auto &track : std::as_const(m_tracks)) {
        if (track.buffers.isEmpty())
            return {};
        count = qMin(count, track.buffers.head().frames - track.consumed);
    }
    if (count <= 0)
        return {};

    const qint64 pts = positionUs();
    m_mixed += count;
    const int channels = m_pcm.channelCount();
    QVector<float> pcm(count * channels, 0.0f);
    for (auto &track : m_tracks) {
        const auto &block = track.buffers.head();
        if (block.pcm.isValid()) {
            const float *samples = block.pcm.constData<float>() + track.consumed * channels;
            for (qsizetype index = 0; index < pcm.size(); ++index)
                pcm[index] += samples[index];
        }
        track.consumed += count;
        if (track.consumed == block.frames) {
            m_queuedBytes -= track.buffers.dequeue().pcm.byteCount();
            track.consumed = 0;
        }
    }
    for (float &sample : pcm)
        sample = std::clamp(sample, -1.0f, 1.0f);
    const QByteArray bytes(reinterpret_cast<const char *>(pcm.constData()), pcm.size() * sizeof(float));
    return QAudioBuffer(bytes, m_pcm, pts);
}

qint64 Mp4AudioMix::positionUs() const
{
    return complete() ? m_endUs : qRound64((m_beginSample + m_mixed) * (1000000.0 / m_pcm.sampleRate()));
}

bool Mp4AudioMix::receivedAll(qsizetype input) const
{
    return m_tracks.at(input).received == m_frameCount;
}
