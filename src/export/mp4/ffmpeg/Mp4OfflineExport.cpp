#include "Mp4OfflineExport.h"
#include "FfmpegGraph.h"
#include "FfmpegProcess.h"

#include <QCoreApplication>
#include <QDir>
#include <QElapsedTimer>
#include <QFile>
#include <QFileInfo>
#include <QStandardPaths>
#include <QTemporaryDir>

#include <cmath>
#include <utility>

using FfmpegProcess::canceled;

bool encodeOfflineMp4(const QList<Mp4Segment> &segments, const QUrl &output, const QVariantList &clips,
                      const QSize &canvas, double fps, const QColor &background,
                      const std::function<void(double)> &progress)
{
    if (segments.isEmpty() || !output.isLocalFile() || !std::isfinite(fps) || fps <= 0
        || canvas.width() < 2 || canvas.height() < 2 || canceled())
        return false;
    QString ffmpeg = QStandardPaths::findExecutable("ffmpeg", {QCoreApplication::applicationDirPath()});
    if (ffmpeg.isEmpty())
        ffmpeg = QStandardPaths::findExecutable("ffmpeg");
    if (ffmpeg.isEmpty())
        return false;

    QList<FfmpegGraph::Span> pictures;
    QList<FfmpegGraph::Span> sounds;
    FfmpegGraph::joinSpans(segments, pictures, sounds);
    // Each run needs a demuxer. Leave very fragmented projects to the bounded reference encoder.
    if (pictures.size() + sounds.size() > 48)
        return false;
    const qint64 duration = segments.last().outUs;
    const QString destination = output.toLocalFile();
    QTemporaryDir scratch(QFileInfo(destination).dir().filePath("offline-XXXXXX"));
    if (!scratch.isValid())
        return false;

    FfmpegGraph::Graph graph{{}, {}, 0, fps};
    const qint64 expectedFrames = graph.frameAt(duration);
    if (expectedFrames == 0)
        return false;
    if (!addPicture(graph, pictures, canvas, background, QDir(scratch.path()))) return false;
    addSound(graph, sounds, duration);
    const QString video = captionOutput(graph, clips, canvas, duration, QDir(scratch.path()));
    if (video.isEmpty() || canceled())
        return false;
    QStringList arguments{"-nostdin", "-hide_banner", "-loglevel", "error", "-nostats", "-y",
                          "-progress", "pipe:1", "-filter_complex_threads", "2"};
    arguments << graph.inputs << "-filter_complex" << graph.filters.join(';')
              << "-map" << video << "-map" << "[aout]" << "-frames:v" << QString::number(expectedFrames)
              << "-fps_mode:v" << "passthrough" << "-c:a" << "aac" << "-b:a" << "128k" << "-ac" << "2"
              << "-movflags" << "+faststart";
    qsizetype commandLength = ffmpeg.size() + destination.size();
    for (const auto &argument : std::as_const(arguments))
        commandLength += argument.size() * 2 + 3;
    if (commandLength > 30000)
        return false;

    const QList<QStringList> codecs{
        {"-c:v", "h264_qsv", "-preset", "veryfast", "-pix_fmt", "nv12", "-global_quality", "23", "-bf", "0"},
        {"-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-crf", "23"}
    };
    for (const auto &codec : codecs) {
        if (canceled())
            break;
        QElapsedTimer clock;
        clock.start();
        if (FfmpegProcess::run(ffmpeg, arguments + codec + QStringList{destination}, expectedFrames, progress)) {
            qInfo("Offline MP4 export: %s, %lld ms", qPrintable(codec.at(1)), clock.elapsed());
            return true;
        }
        QFile::remove(destination);
    }
    return false;
}
