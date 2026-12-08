#include "MediaProbe.h"

#include <QMediaMetaData>
#include <QMediaPlayer>
#include <QSize>

#include <cmath>
#include <numeric>

namespace {
/** Captures the video dimensions and normalizes its nominal rate. */
QVariantMap mediaCanvas(const QMediaMetaData &track, const QMediaMetaData &container)
{
    QSize size = track.value(QMediaMetaData::Resolution).toSize();
    if (size.isEmpty())
        size = container.value(QMediaMetaData::Resolution).toSize();
    if (size.isEmpty())
        return {};

    const auto orientation = track.value(QMediaMetaData::Orientation);
    if ((orientation.isValid() ? orientation : container.value(QMediaMetaData::Orientation)).toInt() % 180 != 0)
        size.transpose();
    QVariantMap canvas{{"width", size.width()}, {"height", size.height()}};

    double fps = track.value(QMediaMetaData::VideoFrameRate).toDouble();
    if (!(fps > 0))
        fps = container.value(QMediaMetaData::VideoFrameRate).toDouble();
    if (std::isfinite(fps) && fps >= 0.001 && fps <= 1000) {
        const auto broadcast = qRound64(fps * 1001 / 1000) * 1000;
        const bool broadcastRate = broadcast == 24000 || broadcast == 30000 || broadcast == 48000
            || broadcast == 60000 || broadcast == 120000;
        if (broadcastRate && std::abs(fps - broadcast / 1001.0) < 0.005) {
            canvas["fpsNum"] = broadcast;
            canvas["fpsDen"] = 1001;
        } else {
            const auto count = qRound64(fps * 1000);
            const auto divisor = std::gcd(count, 1000LL);
            canvas["fpsNum"] = count / divisor;
            canvas["fpsDen"] = 1000 / divisor;
        }
    }
    return canvas;
}
}

QVariantList primaryMediaStreams(const QMediaPlayer &probe, bool loaded)
{
    const qint64 durationMs = loaded ? probe.duration() : 0;
    QVariantList streams;
    if (durationMs > 0 && durationMs <= 9007199254740LL && probe.isSeekable()) {
        /** Adds the primary track with its own duration when the backend exposes it. */
        const auto appendTrack = [&](const QString &kind, const QList<QMediaMetaData> &tracks) {
            if (tracks.isEmpty())
                return;
            const qint64 trackMs = tracks.first().value(QMediaMetaData::Duration).toLongLong();
            const qint64 lengthMs = trackMs > 0 ? qMin(trackMs, durationMs) : durationMs;
            QVariantMap stream{{"index", streams.size()}, {"kind", kind}, {"durationUs", lengthMs * 1000}};
            if (kind == "video") {
                const auto canvas = mediaCanvas(tracks.first(), probe.metaData());
                if (!canvas.isEmpty())
                    stream["canvas"] = canvas;
            }
            streams.append(stream);
        };
        appendTrack("video", probe.videoTracks());
        appendTrack("audio", probe.audioTracks());
    }
    return streams;
}
