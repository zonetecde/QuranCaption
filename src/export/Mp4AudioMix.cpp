#include "Mp4AudioMix.h"

#include <QByteArray>
#include <QString>
#include <QVector>

#include <algorithm>
#include <utility>

namespace {

constexpr int channels = 2;
constexpr int sampleRate = 48000;
constexpr int pendingBytes = 4 * 1024 * 1024;
constexpr int maxResamplerTail = sampleRate / 200;
constexpr double samplesPerUs = sampleRate / 1000000.0;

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
    const QAudioFormat pcm = format();
    qint64 skip = 0;
    qint64 take = m_frameCount - track.received;
    if (buffer.isValid()) {
        if (buffer.format() != pcm) {
            error = QStringLiteral("PCM conversion did not use the project format.");
            return false;
        }

        const qint64 next = track.firstSample + track.received;
        const qint64 start = qRound64(buffer.startTime() * samplesPerUs);
        const int frames = buffer.frameCount();
        if (start + frames <= next)
            return true;
        if (start > next + 1) {
            error = QStringLiteral("Gap in decoded audio at the export interval.");
            return false;
        }

        skip = qMax(0LL, next - start);
        take = qMin(frames - skip, take);
    } else if (track.received == 0 || take > maxResamplerTail) {
        // Qt does not flush its resampler at EOF. Larger gaps still fail the caller's coverage check.
        return true;
    }
    const int stride = pcm.bytesPerFrame();
    const qint64 bytes = take * stride;
    if (m_queuedBytes + bytes > pendingBytes) {
        error = QStringLiteral("Audio mixer input queue is full.");
        return false;
    }

    const QByteArray samples = buffer.isValid()
        ? QByteArray(buffer.constData<char>() + skip * stride, bytes) : QByteArray(bytes, '\0');
    track.buffers.enqueue(QAudioBuffer(samples, pcm));
    track.received += take;
    m_queuedBytes += bytes;
    return true;
}

QAudioBuffer Mp4AudioMix::take(int frameLimit)
{
    qint64 count = qMin(qint64(frameLimit), m_frameCount - m_mixed);
    for (const auto &track : std::as_const(m_tracks)) {
        if (track.buffers.isEmpty())
            return {};
        count = qMin(count, qint64(track.buffers.head().frameCount() - track.consumed));
    }
    if (count <= 0)
        return {};

    const qint64 pts = positionUs();
    m_mixed += count;
    QVector<float> pcm(count * channels, 0.0f);
    for (auto &track : m_tracks) {
        const auto &buffer = track.buffers.head();
        const float *samples = buffer.constData<float>() + track.consumed * channels;
        for (qsizetype index = 0; index < pcm.size(); ++index)
            pcm[index] += samples[index];
        track.consumed += int(count);
        if (track.consumed == buffer.frameCount()) {
            m_queuedBytes -= track.buffers.dequeue().byteCount();
            track.consumed = 0;
        }
    }
    for (float &sample : pcm)
        sample = std::clamp(sample, -1.0f, 1.0f);
    const QByteArray bytes(reinterpret_cast<const char *>(pcm.constData()), pcm.size() * sizeof(float));
    return QAudioBuffer(bytes, format(), pts);
}

qint64 Mp4AudioMix::positionUs() const
{
    return complete() ? m_endUs : qRound64((m_beginSample + m_mixed) / samplesPerUs);
}

bool Mp4AudioMix::receivedAll(qsizetype input) const
{
    return m_tracks.at(input).received == m_frameCount;
}
