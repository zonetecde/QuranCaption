#include "TimelineWav.h"
#include "PcmReader.h"
#include "composition/CompositionPlanner.h"
#include "export/audio/Mp4AudioMix.h"

#include <QDataStream>
#include <QSaveFile>
#include <QtEndian>
#include <algorithm>
#include <limits>
#include <memory>
#include <vector>

namespace {
constexpr int rate = 16000;

/** Writes the fixed PCM header for the final number of samples. */
bool writeHeader(QIODevice &file, qint64 frames)
{
    if (frames <= 0 || frames > (std::numeric_limits<quint32>::max() - 36) / 2)
        return false;
    const quint32 bytes = quint32(frames * 2);
    QDataStream out(&file);
    out.setByteOrder(QDataStream::LittleEndian);
    out.writeRawData("RIFF", 4);
    out << quint32(bytes + 36);
    out.writeRawData("WAVEfmt ", 8);
    out << quint32(16) << quint16(1) << quint16(1) << quint32(rate) << quint32(rate * 2)
        << quint16(2) << quint16(16);
    out.writeRawData("data", 4);
    out << bytes;
    return out.status() == QDataStream::Ok;
}

/** Quantizes a bounded block of the mix to signed little-endian PCM. */
bool writeBlock(QIODevice &file, const QAudioBuffer &block)
{
    if (!block.isValid())
        return false;
    QByteArray bytes(block.frameCount() * 2, Qt::Uninitialized);
    const float *samples = block.constData<float>();
    for (qsizetype i = 0; i < block.frameCount(); ++i) {
        const float mono = (samples[i * 2] + samples[i * 2 + 1]) / 2;
        qToLittleEndian(qint16(qBound(-32768, qRound(mono * 32768), 32767)), bytes.data() + i * 2);
    }
    return file.write(bytes) == bytes.size();
}
}

bool TimelineWav::write(const QVariantMap &project, const QHash<QString, QUrl> &assetUrls, const QString &path,
                        const std::atomic_bool &canceled, QString &error, qint64 *durationUs)
{
    error.clear();
    if (canceled)
        return false;
    bool missingSource = false;
    const auto plan = CompositionPlanner::forExport(project, [&](const QString &id) {
        const auto url = assetUrls.value(id);
        missingSource |= !url.isLocalFile();
        return url;
    }, -1, -1, true);
    if (plan.segments.isEmpty()) {
        error = missingSource ? qtTrId("segmentation.audioReadError") : qtTrId("segmentation.noAudio");
        return false;
    }
    QSaveFile file(path);
    if (!file.open(QIODevice::WriteOnly) || !writeHeader(file, qRound64(plan.durationUs * (rate / 1000000.0)))) {
        error = qtTrId("segmentation.wavError");
        return false;
    }
    QAudioFormat format;
    format.setSampleFormat(QAudioFormat::Float);
    format.setSampleRate(rate);
    format.setChannelConfig(QAudioFormat::ChannelConfigStereo);
    Mp4AudioMix mix(format);
    std::vector<std::unique_ptr<PcmReader>> readers;
    for (const auto &part : plan.segments) {
        if (canceled)
            return false;
        auto prior = std::move(readers);
        readers.clear();
        QList<qint64> offsets;
        for (const auto &source : part.audio) {
            const auto next = std::find_if(prior.begin(), prior.end(), [&](const auto &reader) {
                return reader && reader->decoder.source() == source.url && reader->nextSourceUs == source.inUs;
            });
            readers.push_back(next == prior.end() ? std::make_unique<PcmReader>(source.url, format) : std::move(*next));
            readers.back()->nextSourceUs = source.inUs + part.outUs - part.inUs;
            offsets.append(source.inUs);
        }
        prior.clear();
        mix.begin(part.inUs, part.outUs, offsets);
        while (!mix.complete()) {
            if (canceled)
                return false;
            for (qsizetype i = 0; i < offsets.size(); ++i) {
                if (mix.needsInput(i) && !readers[i]->fill(mix, i, canceled)) {
                    error = qtTrId("segmentation.audioReadError");
                    return false;
                }
            }
            if (!writeBlock(file, mix.take(4096))) {
                error = qtTrId("segmentation.wavError");
                return false;
            }
        }
    }
    if (canceled)
        return false;
    if (!file.commit()) {
        error = qtTrId("segmentation.wavError");
        return false;
    }
    if (durationUs)
        *durationUs = plan.durationUs;
    return true;
}
