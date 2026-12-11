#include "VisualProvider.h"
#include <QJsonArray>
#include <limits>

namespace {
/** Accepts MP4 links hosted by Pexels or its documented Vimeo video endpoint. */
QString pexelsVideoUrl(const QString &value)
{
    const QUrl url(value);
    if (url.host() == "player.vimeo.com" && url.path().startsWith("/external/"))
        return visualUrl(value, "player.vimeo.com");
    return visualUrl(value, "pexels.com");
}

/** Picks the largest Pexels MP4 for import or the closest 360p rendition for hover. */
QJsonObject pexelsVideo(const QJsonArray &files, bool preview)
{
    QJsonObject best;
    qint64 bestScore = std::numeric_limits<qint64>::min();
    for (const auto &entry : files) {
        const auto file = entry.toObject();
        const int width = file["width"].toInt(), height = file["height"].toInt();
        const qint64 score = preview ? -qAbs(qMin(width, height) - 360) : qint64(width) * height;
        if (file["file_type"] == "video/mp4" && !pexelsVideoUrl(file["link"].toString()).isEmpty() && score > bestScore) {
            best = file;
            bestScore = score;
        }
    }
    return best;
}

/** Maps a Pexels search row to the selected original and credit. */
QVariantMap pexelsItem(const QJsonObject &entry, bool video)
{
    const auto files = entry["video_files"].toArray();
    const auto file = video ? pexelsVideo(files, false) : entry;
    const auto sources = entry["src"].toObject();
    const auto user = entry["user"].toObject();
    return {{"url", video ? file["link"].toString() : visualUrl(sources["original"].toString(), "pexels.com")},
        {"thumbnail", visualUrl(video ? entry["image"].toString() : sources["medium"].toString(), "pexels.com")},
        {"previewImage", visualUrl(sources["large"].toString(), "pexels.com")},
        {"previewVideo", pexelsVideo(files, true)["link"].toString()},
        {"width", file["width"].toInt()}, {"height", file["height"].toInt()}, {"duration", entry["duration"].toDouble(-1)},
        {"author", video ? user["name"].toString() : entry["photographer"].toString()},
        {"pageUrl", visualUrl(entry["url"].toString(), "pexels.com")}, {"title", entry["alt"].toString()}};
}
}

QVariantMap stockItem(const QString &provider, const QJsonObject &entry, bool video)
{
    if (provider == "pexels")
        return pexelsItem(entry, video);
    const auto videos = entry["videos"].toObject();
    QString url, thumbnail;
    int width = 0, height = 0;
    if (video) {
        for (const auto size : {"large", "medium", "small", "tiny"}) {
            const auto file = videos.value(size).toObject();
            url = visualUrl(file["url"].toString(), "pixabay.com");
            if (!url.isEmpty()) {
                width = file["width"].toInt();
                height = file["height"].toInt();
                thumbnail = visualUrl(file["thumbnail"].toString(), "pixabay.com");
                break;
            }
        }
    } else {
        width = entry["imageWidth"].toInt();
        height = entry["imageHeight"].toInt();
        for (const auto rendition : {"imageURL", "fullHDURL", "largeImageURL", "webformatURL"}) {
            url = visualUrl(entry.value(rendition).toString(), "pixabay.com");
            if (url.isEmpty())
                continue;
            const QString variant(rendition);
            if (variant == "webformatURL") {
                width = entry["webformatWidth"].toInt();
                height = entry["webformatHeight"].toInt();
            } else if (variant != "imageURL") {
                const int bound = variant == "fullHDURL" ? 1920 : 1280;
                if (qMax(width, height) > bound) {
                    const double scale = double(bound) / qMax(width, height);
                    width = qRound(width * scale);
                    height = qRound(height * scale);
                }
            }
            break;
        }
        thumbnail = visualUrl(entry["webformatURL"].toString(entry["previewURL"].toString()), "pixabay.com");
    }
    return {{"url", url}, {"thumbnail", thumbnail}, {"width", width}, {"height", height},
        {"previewVideo", visualUrl(videos["tiny"].toObject()["url"].toString(), "pixabay.com")},
        {"duration", entry["duration"].toDouble(-1)}, {"author", entry["user"].toString()},
        {"pageUrl", visualUrl(entry["pageURL"].toString(), "pixabay.com")}, {"title", entry["tags"].toString()}};
}
