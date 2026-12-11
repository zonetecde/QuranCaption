#pragma once

#include "composition/CompositionPlan.h"
#include <QStringList>

#include <cmath>

class QDir;

namespace FfmpegGraph {

struct Span {
    qint64 in;
    qint64 out;
    Mp4Source source;
};

/** Joins adjacent runs for each independent FFmpeg input stream. */
void joinSpans(const QList<Mp4Segment> &segments, QList<Span> &pictures, QList<Span> &sounds);
/** Formats decimal seconds for FFmpeg inputs and filters. */
QString seconds(qint64 us);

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

/** Builds the composite picture stream for the selected canvas. */
bool addPicture(Graph &graph, const QList<Span> &pictures, const QSize &canvas, const QColor &background,
                const QDir &scratch);
/** Builds the mixed soundtrack with a full-length silent reference. */
void addSound(Graph &graph, const QList<Span> &sounds, qint64 duration);
/** Prepares caption images and returns the final picture label. */
QString captionOutput(Graph &graph, const QVariantList &clips, const QSize &canvas,
                      qint64 duration, const QDir &scratch);
}
