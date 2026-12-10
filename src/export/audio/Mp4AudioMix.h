#pragma once

#include <QAudioBuffer>
#include <QList>
#include <QQueue>

/** Aligns bounded PCM queues by sample number and mixes them into the export format. */
class Mp4AudioMix
{
public:
    /** Uses the supplied floating-point PCM format for both decoding and mixing. */
    explicit Mp4AudioMix(QAudioFormat pcm = format()) : m_pcm(pcm) {}
    /** Returns the PCM format requested from every decoder. */
    static QAudioFormat format();
    /** Prepares one interval using source offsets for each active audio occurrence. */
    void begin(qint64 inUs, qint64 outUs, const QList<qint64> &sourceOffsets);
    /** Retains only the samples from this buffer that belong to the interval. */
    bool append(qsizetype input, const QAudioBuffer &buffer, QString &error);
    /** Produces the next mixed block, or silence when the interval has no audio. */
    QAudioBuffer take(int frameLimit);
    /** Returns the project timestamp of the next sample. */
    qint64 positionUs() const;
    /** Returns whether all audio for the selected interval has been mixed. */
    bool complete() const { return m_mixed == m_frameCount; }
    /** Returns whether the decoder supplied the complete requested interval. */
    bool receivedAll(qsizetype input) const;
    /** Indicates that this track must supply another block before mixing can advance. */
    bool needsInput(qsizetype input) const { return !receivedAll(input) && m_tracks.at(input).buffers.isEmpty(); }
    /** Returns whether this interval is generated silence. */
    bool silent() const { return m_tracks.isEmpty(); }

private:
    struct Block {
        QAudioBuffer pcm;
        qint64 frames = 0;
    };

    struct Track {
        qint64 firstSample = 0;
        qint64 received = 0;
        qint64 consumed = 0;
        QQueue<Block> buffers;
    };

    QAudioFormat m_pcm;
    QList<Track> m_tracks;
    qint64 m_beginSample = 0;
    qint64 m_endUs = 0;
    qint64 m_frameCount = 0;
    qint64 m_mixed = 0;
    qint64 m_queuedBytes = 0;
};
