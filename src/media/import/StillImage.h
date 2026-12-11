#pragma once

#include <QImageReader>

namespace StillImage {
inline constexpr qint64 defaultDurationUs = 5000000;
/** Reads one raster photograph with its embedded orientation and alpha channel intact. */
inline QImage read(const QString &path)
{
    QImageReader reader(path);
    reader.setDecideFormatFromContent(true);
    const auto format = reader.format().toLower();
    if (format != "jpeg" && format != "png" && format != "webp" && format != "bmp") return {};
    if (reader.supportsAnimation() && reader.imageCount() > 1) return {};
    reader.setAutoTransform(true);
    return reader.read();
}
}
