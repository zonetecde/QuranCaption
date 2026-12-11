#include "FfmpegGraph.h"
#include "media/import/StillImage.h"
#include "subtitles/render/SubtitleRender.h"

#include <QDir>

#include <algorithm>
#include <utility>

namespace FfmpegGraph {
namespace {

/** Checks whether a source continues without a cut in timeline or source time. */
bool continues(const Span &span, qint64 at, const Mp4Source &source)
{
    return span.out == at && span.source.url == source.url
        && (source.url.isEmpty() || span.source.inUs + at - span.in == source.inUs);
}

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

/** Builds a single picture stream from the visible runs and the canvas background. */
bool addPicture(Graph &graph, const QList<Span> &pictures, const QSize &canvas, const QColor &background,
                const QDir &scratch)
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
        } else if (span.source.still) {
            const auto still = StillImage::read(span.source.url.toLocalFile());
            QImage frame(canvas, QImage::Format_RGB32);
            if (still.isNull() || frame.isNull()) return false;
            SubtitleRender::composeFrame(frame, still, background, {});
            const auto path = scratch.filePath(QStringLiteral("still-%1.png").arg(graph.inputCount));
            if (!frame.save(path)) return false;
            graph.inputs << "-loop" << "1" << "-framerate" << rate << "-i" << path;
            filter = QStringLiteral("[%1:v:0]setsar=1").arg(graph.inputCount++);
        } else {
            const qint64 seekUs = qMax(0LL, span.source.inUs - 500000);
            const qint64 offset = span.source.inUs - seekUs + graph.timestamp(first) - span.in;
            const int input = graph.mediaInput(span.source.url, seekUs);
            filter = QStringLiteral("[%1:v:0]setpts=PTS-(%2)/TB,fps=%3:start_time=0:round=up,"
                                    "tpad=stop_mode=clone:stop=-1")
                         .arg(input).arg(seconds(offset), rate);
        }
        filter += QStringLiteral(",trim=end_frame=%1").arg(count);
        if (!span.source.url.isEmpty() && !span.source.still) {
            filter += QStringLiteral(",scale=%1:%2:force_original_aspect_ratio=decrease:force_divisible_by=2,"
                                     "pad=%1:%2:(ow-iw)/2:(oh-ih)/2:%3,setsar=1")
                          .arg(canvas.width()).arg(canvas.height()).arg(color);
        }
        graph.filters << filter + ",format=yuv420p,setpts=PTS-STARTPTS" + label;
        labels << label;
    }
    graph.filters << labels.join(QString{}) + QStringLiteral("concat=n=%1:v=1:a=0,setpts=round(N/(%2*TB))[picture]")
                                                   .arg(labels.size()).arg(rate);
    return true;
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

}
