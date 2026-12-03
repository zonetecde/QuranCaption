#include "Mp4OfflineExport.h"
#include "subtitles/SubtitleRender.h"

#include <QCoreApplication>
#include <QDir>
#include <QElapsedTimer>
#include <QFile>
#include <QFileInfo>
#include <QHash>
#include <QImage>
#include <QPainter>
#include <QProcess>
#include <QStandardPaths>
#include <QTemporaryDir>
#include <QThread>

#include <algorithm>
#include <cmath>
#include <utility>

namespace {

struct Span {
    qint64 in;
    qint64 out;
    Mp4Source source;
};

/** Checks whether a source continues without a cut in timeline or source time. */
bool continues(const Span &span, qint64 at, const Mp4Source &source)
{
    return span.out == at && span.source.url == source.url
        && (source.url.isEmpty() || span.source.inUs + at - span.in == source.inUs);
}

/** Keeps a picture or sound reader across cuts that only affect other streams. */
void joinSpans(const QList<Mp4Segment> &segments, QList<Span> &pictures, QList<Span> &sounds)
{
    QList<qsizetype> previousAudio;
    for (const auto &part : segments) {
        if (!pictures.isEmpty() && continues(pictures.last(), part.inUs, part.picture))
            pictures.last().out = part.outUs;
        else
            pictures.append({part.inUs, part.outUs, part.picture});

        QList<qsizetype> currentAudio;
        for (const auto &source : part.audio) {
            const auto prior = std::find_if(previousAudio.cbegin(), previousAudio.cend(), [&](qsizetype index) {
                return continues(sounds.at(index), part.inUs, source);
            });
            if (prior == previousAudio.cend()) {
                currentAudio.append(sounds.size());
                sounds.append({part.inUs, part.outUs, source});
            } else {
                const auto index = *prior;
                previousAudio.removeOne(index);
                sounds[index].out = part.outUs;
                currentAudio.append(index);
            }
        }
        previousAudio = std::move(currentAudio);
    }
}

/** Formats a project time as decimal seconds for an FFmpeg input or filter. */
QString seconds(qint64 us)
{
    return QString::number(us / 1000000.0, 'f', 6);
}

/** Checks cancellation in the worker thread shared by the two encoders. */
bool canceled()
{
    return QThread::currentThread()->isInterruptionRequested();
}

struct Graph {
    QStringList inputs;
    QStringList filters;
    int inputCount = 0;
    double fps;

    /** Finds the first output frame whose rounded presentation time is at or after a cut. */
    qint64 frameAt(qint64 us) const
    {
        return qMax(0LL, qint64(std::ceil((us - 0.5) * fps / 1000000.0)));
    }

    /** Returns the same project PTS the reference encoder uses. */
    qint64 timestamp(qint64 frame) const
    {
        return qRound64(frame * 1000000.0 / fps);
    }

    /** Adds a separately seekable source, limiting decoder threads per reader. */
    int mediaInput(const QUrl &url, qint64 seekUs)
    {
        inputs << "-threads" << "2" << "-ss" << seconds(seekUs) << "-i" << url.toLocalFile();
        return inputCount++;
    }
};

/** Builds a single picture stream from the visible runs and the canvas background. */
void addPicture(Graph &graph, const QList<Span> &pictures, const QSize &canvas, const QColor &background)
{
    const QString rate = QString::number(graph.fps, 'g', 14);
    const QString color = "0x" + background.name().mid(1);
    QStringList labels;
    for (const auto &span : pictures) {
        const qint64 first = graph.frameAt(span.in);
        const qint64 count = graph.frameAt(span.out) - first;
        if (count == 0)
            continue;
        const QString label = QStringLiteral("[v%1]").arg(labels.size());
        QString filter;
        if (span.source.url.isEmpty()) {
            filter = QStringLiteral("color=c=%1:s=%2x%3:r=%4").arg(color)
                         .arg(canvas.width()).arg(canvas.height()).arg(rate);
        } else {
            const qint64 seekUs = qMax(0LL, span.source.inUs - 500000);
            const qint64 offset = span.source.inUs - seekUs + graph.timestamp(first) - span.in;
            const int input = graph.mediaInput(span.source.url, seekUs);
            filter = QStringLiteral("[%1:v:0]setpts=PTS-(%2)/TB,fps=%3:start_time=0:round=up,"
                                    "tpad=stop_mode=clone:stop=-1")
                         .arg(input).arg(seconds(offset), rate);
        }
        filter += QStringLiteral(",trim=end_frame=%1").arg(count);
        if (!span.source.url.isEmpty()) {
            filter += QStringLiteral(",scale=%1:%2:force_original_aspect_ratio=decrease:force_divisible_by=2,"
                                     "pad=%1:%2:(ow-iw)/2:(oh-ih)/2:%3,setsar=1")
                          .arg(canvas.width()).arg(canvas.height()).arg(color);
        }
        graph.filters << filter + ",format=yuv420p,setpts=PTS-STARTPTS" + label;
        labels << label;
    }
    graph.filters << labels.join(QString{}) + QStringLiteral("concat=n=%1:v=1:a=0,setpts=round(N/(%2*TB))[picture]")
                                                   .arg(labels.size()).arg(rate);
}

/** Aligns and sums the stereo PCM inputs over a silent full-length reference stream. */
void addSound(Graph &graph, const QList<Span> &sounds, qint64 duration)
{
    /** Matches the reference mixer's rounded 48 kHz sample boundaries. */
    const auto sample = [](qint64 us) { return qRound64(us * (48000.0 / 1000000.0)); };
    graph.filters << QStringLiteral("anullsrc=r=48000:cl=stereo,atrim=end_sample=%1[silence]").arg(sample(duration));
    QStringList labels{"[silence]"};
    for (const auto &span : sounds) {
        const qint64 start = sample(span.in);
        const qint64 count = sample(span.out) - start;
        if (count == 0)
            continue;
        const int input = graph.mediaInput(span.source.url, span.source.inUs);
        const QString label = QStringLiteral("[a%1]").arg(labels.size());
        graph.filters << QStringLiteral("[%1:a:0]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
                                        "atrim=end_sample=%2,asetpts=N/SR/TB,adelay=%3S:all=1")
                             .arg(input).arg(count).arg(start) + label;
        labels << label;
    }
    graph.filters << labels.join(QString{}) + QStringLiteral("amix=inputs=%1:duration=first:normalize=0,"
                    "aeval=exprs='clip(val(0),-1,1)|clip(val(1),-1,1)':channel_layout=stereo,"
                    "aformat=channel_layouts=stereo[aout]").arg(labels.size());
}

/** Bakes a transparent caption once per distinct visible string and reuses it on the frame grid. */
QString captionOutput(Graph &graph, const QVariantList &clips, const QSize &canvas,
                      qint64 duration, const QDir &scratch)
{
    if (clips.isEmpty())
        return "[picture]";
    const qint64 frames = graph.frameAt(duration);
    QList<qint64> cuts{0, frames};
    for (const auto &entry : clips) {
        const auto clip = entry.toMap();
        cuts << graph.frameAt(clip.value("inUs").toLongLong()) << graph.frameAt(clip.value("outUs").toLongLong());
    }
    std::sort(cuts.begin(), cuts.end());
    cuts.erase(std::unique(cuts.begin(), cuts.end()), cuts.end());

    QHash<QString, QString> images;
    QByteArray playlist("ffconcat version 1.0\n");
    for (qsizetype i = 1; i < cuts.size(); ++i) {
        if (canceled())
            return {};
        const qint64 start = graph.timestamp(cuts.at(i - 1));
        const QString caption = SubtitleRender::textAt(clips, start);
        if (!images.contains(caption)) {
            const QString name = QStringLiteral("caption-%1.png").arg(images.size());
            QImage image(canvas, QImage::Format_ARGB32_Premultiplied);
            if (image.isNull())
                return {};
            image.fill(Qt::transparent);
            {
                QPainter painter(&image);
                SubtitleRender::paint(painter, QRectF(QPointF(), QSizeF(canvas)), caption);
            }
            if (!image.save(scratch.filePath(name)))
                return {};
            images.insert(caption, name);
        }
        // Absolute frame times avoid accumulating fractional-frame rounding across cues.
        playlist += "file '" + images.value(caption).toLatin1() + "'\noption framerate 1000000\nduration "
            + seconds(graph.timestamp(cuts.at(i)) - start).toLatin1() + '\n';
    }
    const QString path = scratch.filePath("captions.ffconcat");
    QFile file(path);
    if (!file.open(QIODevice::WriteOnly) || file.write(playlist) != playlist.size() || !file.flush())
        return {};
    graph.inputs << "-f" << "concat" << "-safe" << "0" << "-i" << path;
    graph.filters << QStringLiteral("[picture][%1:v:0]overlay=eof_action=repeat:repeatlast=1[captioned]")
                         .arg(graph.inputCount++);
    return "[captioned]";
}

/** Runs FFmpeg with cancellable waits and verifies the reported video-frame count. */
bool run(const QString &ffmpeg, const QStringList &arguments, qint64 expectedFrames,
         const std::function<void(double)> &progress)
{
    QProcess process;
    process.setProgram(ffmpeg);
    process.setArguments(arguments);
    process.start(QIODevice::ReadOnly);
    if (!process.waitForStarted(3000))
        return false;

    QByteArray pending;
    qint64 frames = 0;
    QElapsedTimer idle;
    idle.start();
    do {
        process.waitForReadyRead(100);
        pending += process.readAllStandardOutput();
        process.readAllStandardError();
        for (qsizetype end; (end = pending.indexOf('\n')) >= 0; pending.remove(0, end + 1)) {
            const QByteArray line = pending.first(end);
            if (line.startsWith("frame=")) {
                const qint64 count = line.sliced(6).trimmed().toLongLong();
                if (count > frames) {
                    frames = count;
                    idle.restart();
                    progress(qMin(0.99, double(frames) / expectedFrames));
                }
            }
        }
        if (canceled() || idle.elapsed() > 30000) {
            process.kill();
            process.waitForFinished();
            return false;
        }
    } while (process.state() != QProcess::NotRunning);

    return process.exitStatus() == QProcess::NormalExit && process.exitCode() == 0 && frames == expectedFrames;
}

}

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

    QList<Span> pictures;
    QList<Span> sounds;
    joinSpans(segments, pictures, sounds);
    // Each run needs a demuxer. Leave very fragmented projects to the bounded reference encoder.
    if (pictures.size() + sounds.size() > 48)
        return false;
    const qint64 duration = segments.last().outUs;
    const QString destination = output.toLocalFile();
    QTemporaryDir scratch(QFileInfo(destination).dir().filePath("offline-XXXXXX"));
    if (!scratch.isValid())
        return false;

    Graph graph{{}, {}, 0, fps};
    const qint64 expectedFrames = graph.frameAt(duration);
    if (expectedFrames == 0)
        return false;
    addPicture(graph, pictures, canvas, background);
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
        if (run(ffmpeg, arguments + codec + QStringList{destination}, expectedFrames, progress)) {
            qInfo("Offline MP4 export: %s, %lld ms", qPrintable(codec.at(1)), clock.elapsed());
            return true;
        }
        QFile::remove(destination);
    }
    return false;
}
