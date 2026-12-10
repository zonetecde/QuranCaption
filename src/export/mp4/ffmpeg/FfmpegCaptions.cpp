#include "FfmpegGraph.h"
#include "FfmpegProcess.h"
#include "subtitles/render/SubtitleRender.h"

#include <QDir>
#include <QFile>
#include <QHash>
#include <QImage>
#include <QPainter>

#include <algorithm>

namespace FfmpegGraph {

/** Bakes each distinct visible caption stack once and reuses it on the frame grid. */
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

    QHash<QStringList, QString> images;
    QByteArray playlist("ffconcat version 1.0\n");
    for (qsizetype i = 1; i < cuts.size(); ++i) {
        if (FfmpegProcess::canceled())
            return {};
        const qint64 start = graph.timestamp(cuts.at(i - 1));
        const auto captions = SubtitleRender::textsAt(clips, start);
        if (!images.contains(captions)) {
            const QString name = QStringLiteral("caption-%1.png").arg(images.size());
            QImage image(canvas, QImage::Format_ARGB32_Premultiplied);
            if (image.isNull())
                return {};
            image.fill(Qt::transparent);
            {
                QPainter painter(&image);
                SubtitleRender::paint(painter, QRectF(QPointF(), QSizeF(canvas)), captions);
            }
            if (!image.save(scratch.filePath(name)))
                return {};
            images.insert(captions, name);
        }
        // Absolute frame times avoid accumulating fractional-frame rounding across cues.
        playlist += "file '" + images.value(captions).toLatin1() + "'\noption framerate 1000000\nduration "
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

}
