#include "HlsMux.h"
#include <QCoreApplication>

#ifdef Q_OS_ANDROID
#include <QFile>
#include <media/NdkMediaExtractor.h>
#include <media/NdkMediaMuxer.h>
#include <memory>

namespace {
/** Owns an NDK extractor and its selected destination track. */
struct Track {
    QFile file;
    std::unique_ptr<AMediaExtractor, decltype(&AMediaExtractor_delete)> reader{AMediaExtractor_new(), AMediaExtractor_delete};
    ssize_t index = -1;
    qint64 time = -1;
};

/** Registers the requested track's codec format and initializes its first timestamp. */
bool openTrack(Track &track, const QString &path, const QByteArray &prefix, AMediaMuxer *muxer)
{
    track.file.setFileName(path);
    auto *reader = track.reader.get();
    if (!reader || !track.file.open(QIODevice::ReadOnly)
        || AMediaExtractor_setDataSourceFd(reader, track.file.handle(), 0, track.file.size()) != AMEDIA_OK)
        return false;
    for (size_t i = 0; i < AMediaExtractor_getTrackCount(reader); ++i) {
        const std::unique_ptr<AMediaFormat, decltype(&AMediaFormat_delete)> format(
            AMediaExtractor_getTrackFormat(reader, i), AMediaFormat_delete);
        const char *mime = nullptr;
        if (!format || !AMediaFormat_getString(format.get(), AMEDIAFORMAT_KEY_MIME, &mime)
            || !QByteArray(mime).startsWith(prefix))
            continue;
        track.index = AMediaMuxer_addTrack(muxer, format.get());
        if (track.index < 0 || AMediaExtractor_selectTrack(reader, i) != AMEDIA_OK)
            return false;
        track.time = AMediaExtractor_getSampleTime(reader);
        // The extractor exposes AAC encoder preroll as real packets before presentation time zero.
        while (prefix == "audio/" && track.time < 0 && AMediaExtractor_getSampleTrackIndex(reader) >= 0) {
            if (!AMediaExtractor_advance(reader))
                return false;
            track.time = AMediaExtractor_getSampleTime(reader);
        }
        return track.time >= 0;
    }
    return false;
}

/** Copies one compressed sample and advances its source track. */
bool copySample(Track &track, AMediaMuxer *muxer, QByteArray &buffer)
{
    auto *reader = track.reader.get();
    auto *data = reinterpret_cast<uint8_t *>(buffer.data());
    const auto count = AMediaExtractor_readSampleData(reader, data, buffer.size());
    const auto flags = AMediaExtractor_getSampleFlags(reader);
    if (count <= 0 || count >= buffer.size() || (flags & AMEDIAEXTRACTOR_SAMPLE_FLAG_ENCRYPTED))
        return false;
    AMediaCodecBufferInfo info{};
    info.presentationTimeUs = track.time;
    info.size = int32_t(count);
    info.flags = flags & AMEDIAEXTRACTOR_SAMPLE_FLAG_SYNC;
    if (AMediaMuxer_writeSampleData(muxer, size_t(track.index), data, &info) != AMEDIA_OK)
        return false;
    track.time = AMediaExtractor_advance(reader) ? AMediaExtractor_getSampleTime(reader) : -1;
    return true;
}
}

QString muxHlsTracks(const QString &video, const QString &audio, const QString &output, const std::atomic_bool &cancelled)
{
    const QString error = qtTrId("visual.hlsMux");
    QFile file(output);
    if (!file.open(QIODevice::ReadWrite | QIODevice::Truncate))
        return error;
    const std::unique_ptr<AMediaMuxer, decltype(&AMediaMuxer_delete)> muxer(
        AMediaMuxer_new(file.handle(), AMEDIAMUXER_OUTPUT_FORMAT_MPEG_4), AMediaMuxer_delete);
    Track picture, sound;
    if (!muxer || !openTrack(picture, video, "video/", muxer.get()) || !openTrack(sound, audio, "audio/", muxer.get())
        || AMediaMuxer_start(muxer.get()) != AMEDIA_OK)
        return error;
    QByteArray buffer(16 * 1024 * 1024, Qt::Uninitialized);
    while (!cancelled && (picture.time >= 0 || sound.time >= 0)) {
        auto &next = sound.time < 0 || (picture.time >= 0 && picture.time <= sound.time) ? picture : sound;
        if (!copySample(next, muxer.get(), buffer))
            return error;
    }
    return AMediaMuxer_stop(muxer.get()) == AMEDIA_OK && !cancelled ? QString{} : error;
}
#elif !defined(Q_OS_IOS)
#include "media/sources/link/LinkProcess.h"
#include "media/sources/link/LinkTools.h"

QString muxHlsTracks(const QString &video, const QString &audio, const QString &output, const std::atomic_bool &cancelled)
{
    QString error;
    const auto ffmpeg = LinkTools::ffmpeg(cancelled, &error, [](const QString &, double) {});
    if (ffmpeg.isEmpty())
        return error.isEmpty() ? qtTrId("visual.hlsFfmpeg") : error;
    const QStringList args{"-nostdin", "-v", "error", "-i", video, "-i", audio, "-map", "0:v:0",
        "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", output};
    return LinkProcess::run(ffmpeg, args, cancelled, &error, {}, {}, QProcessEnvironment::systemEnvironment(), 120000)
        ? QString{} : qtTrId("visual.hlsMux");
}
#endif
