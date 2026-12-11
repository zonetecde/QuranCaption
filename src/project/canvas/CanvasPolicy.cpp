#include "CanvasPolicy.h"

#include <QSet>
#include <numeric>

namespace {
/** Finds the source format of the first placed video. */
QVariantMap firstVideoCanvas(const QVariantMap &project)
{
    QSet<QString> videoTracks;
    for (const QVariant &entry : project.value("tracks").toList()) {
        const auto track = entry.toMap();
        if (track.value("kind").toString() == "video")
            videoTracks.insert(track.value("id").toString());
    }
    QSet<QString> stillImages;
    for (const QVariant &entry : project.value("assets").toList()) {
        const auto asset = entry.toMap();
        if (asset.value("stillImage").toBool())
            stillImages.insert(asset.value("id").toString());
    }
    QVariantMap first;
    for (const QVariant &entry : project.value("clips").toList()) {
        const auto clip = entry.toMap();
        if (videoTracks.contains(clip.value("trackId").toString())
            && !stillImages.contains(clip.value("assetId").toString())
            && (first.isEmpty() || clip.value("inUs").toLongLong() < first.value("inUs").toLongLong()))
            first = clip;
    }
    if (first.isEmpty())
        return {};

    for (const QVariant &entry : project.value("assets").toList()) {
        const auto asset = entry.toMap();
        if (asset.value("id") != first.value("assetId"))
            continue;
        for (const QVariant &item : asset.value("streams").toList()) {
            const auto stream = item.toMap();
            if (stream.value("index").toLongLong() == first.value("streamIndex").toLongLong())
                return stream.value("canvas").toMap();
        }
        return {};
    }
    return {};
}
}

QVariantMap CanvasPolicy::offer(const QVariantMap &project)
{
    const QString id = project.value("id").toString();
    if (id.isEmpty())
        return {};
    const auto source = firstVideoCanvas(project);
    const int width = source.value("width").toInt();
    const int height = source.value("height").toInt();
    if (width <= 0 || height <= 0)
        return {};

    const auto current = project.value("canvas").toMap();
    QVariantMap proposed = current;
    proposed["width"] = width;
    proposed["height"] = height;
    const int numerator = source.value("fpsNum").toInt();
    const int denominator = source.value("fpsDen").toInt();
    if (numerator > 0 && denominator > 0) {
        const int divisor = std::gcd(numerator, denominator);
        proposed["fpsNum"] = numerator / divisor;
        proposed["fpsDen"] = denominator / divisor;
    }
    if (proposed == current)
        return {};

    return proposed;
}
