#include "CompositionPlanner.h"
#include "CompositionTracks.h"
#include "project/document/TimelineQueries.h"
#include "subtitles/corpus/QuranText.h"
#include "subtitles/render/SubtitleRender.h"

#include <algorithm>
#include <utility>

namespace {

struct MediaSpan {
    qint64 start = 0;
    qint64 end = 0;
    Mp4Source source;
    qsizetype videoOrder = -1;
};

/** Checks whether adjacent sections use consecutive samples from the same source. */
bool continues(const Mp4Segment &previous, const Mp4Segment &next)
{
    const qint64 elapsed = previous.outUs - previous.inUs;
    /** Compares the underlying stream and its advancing source offset. */
    const auto sameSource = [elapsed](const Mp4Source &left, const Mp4Source &right) {
        return left.url == right.url && (left.url.isEmpty() || left.inUs + elapsed == right.inUs);
    };
    return sameSource(previous.picture, next.picture)
        && std::equal(previous.audio.cbegin(), previous.audio.cend(), next.audio.cbegin(), next.audio.cend(), sameSource);
}

}

CompositionPlan CompositionPlanner::forExport(const QVariantMap &project,
                                              const std::function<QUrl(const QString &)> &assetUrl,
                                              qint64 inUs, qint64 outUs, bool audioOnly)
{
    const bool markedRange = inUs != -1 || outUs != -1;
    if (markedRange && (inUs < 0 || outUs <= inUs))
        return {};
    const qint64 origin = markedRange ? inUs : 0;
    const QVariantMap canvas = project.value("canvas").toMap();
    const int width = canvas.value("width").toInt();
    const int height = canvas.value("height").toInt();
    const int fpsNum = canvas.value("fpsNum").toInt();
    const int fpsDen = canvas.value("fpsDen").toInt();
    if (!audioOnly && (width <= 0 || height <= 0 || width % 2 || height % 2 || width > 4096 || height > 4096
        || fpsNum <= 0 || fpsDen <= 0))
        return {};

    const double fps = fpsDen > 0 ? double(fpsNum) / fpsDen : 0;
    if (!audioOnly && (fps < 1 || fps > 60))
        return {};

    const auto tracks = project.value("tracks").toList();
    const CompositionTracks layout(tracks);

    QVariantList renderClips;
    QList<MediaSpan> media;
    QList<qint64> cuts{0};
    qint64 end = 0;
    for (const QVariant &entry : project.value("clips").toList()) {
        QVariantMap clip = entry.toMap();
        const QString track = clip.value("trackId").toString();
        const QString kind = layout.kind(track);
        const bool enabled = layout.enabled(track);
        if (audioOnly && (!enabled || kind != "audio"))
            continue;
        const qint64 originalStart = clip.value("inUs").toLongLong();
        const qint64 originalEnd = clip.value("outUs").toLongLong();
        end = qMax(end, originalEnd);
        const qint64 start = qMax(originalStart, origin);
        const qint64 out = markedRange ? qMin(originalEnd, outUs) : originalEnd;
        if (!enabled || start >= out)
            continue;
        if (kind == "subtitle") {
            const QVariantList translations = clip.value("translations").toList();
            if (QuranText::resolve(clip.value("content").toMap()).isEmpty()
                || std::any_of(translations.cbegin(), translations.cend(), [](const QVariant &entry) {
                    return entry.toMap().value("kind").toString() != "freeText";
                }))
                return {};
            clip["inUs"] = start - origin;
            clip["outUs"] = out - origin;
            renderClips.append(clip);
            continue;
        }
        const QUrl source = assetUrl(clip.value("assetId").toString());
        if ((kind != "video" && kind != "audio") || !source.isLocalFile())
            return {};
        const qint64 sourceStart = clip.value("sourceInUs").toLongLong() + start - originalStart;
        const bool still = kind == "video" && ProjectData::isStillImage(project, clip.value("assetId").toString());
        media.append({start - origin, out - origin, {source, sourceStart, still}, layout.videoOrder(track)});
        cuts.append(start - origin);
        cuts.append(out - origin);
    }

    if (markedRange && outUs > end)
        return {};
    const qint64 duration = markedRange ? outUs - origin : end;
    cuts.append(duration);
    std::sort(cuts.begin(), cuts.end());
    cuts.erase(std::unique(cuts.begin(), cuts.end()), cuts.end());
    QList<Mp4Segment> segments;
    for (qsizetype i = 1; i < cuts.size(); ++i) {
        Mp4Segment part{cuts[i - 1], cuts[i], {}, {}};
        qsizetype top = -1;
        for (const auto &span : std::as_const(media)) {
            if (span.start > part.inUs || span.end < part.outUs)
                continue;
            const Mp4Source source{span.source.url, span.source.inUs + part.inUs - span.start, span.source.still};
            if (span.videoOrder < 0) {
                part.audio.append(source);
            } else if (CompositionTracks::covers(span.videoOrder, top)) {
                part.picture = source;
                top = span.videoOrder;
            }
        }
        if (!segments.isEmpty() && continues(segments.constLast(), part))
            segments.last().outUs = part.outUs;
        else
            segments.append(std::move(part));
    }

    const QColor background(canvas.value("background", "#090b0d").toString());
    return {segments, SubtitleRender::clipsInTrackOrder(tracks, renderClips), QSize(width, height), fps, duration, background};
}
