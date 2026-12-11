#include "VisualProvider.h"
#include <QJsonArray>
#include <tuple>

namespace {
/** Checks the real image or video CDN and the supported media extensions. */
QString mediaUrl(const QJsonObject &file, bool video)
{
    const QString value = visualUrl(file.value("url").toString(), "pinimg.com");
    const QUrl url(value);
    const auto suffix = url.path().section('.', -1).toLower();
    if (video)
        return (url.host() == "v.pinimg.com" || url.host() == "v1.pinimg.com")
            && (suffix == "mp4" || suffix == "m3u8") ? value : QString{};
    return url.host() == "i.pinimg.com" && QStringList{"jpg","jpeg","png","webp","gif"}.contains(suffix)
        ? value : QString{};
}
}

QVariantMap pinterestItem(const QJsonObject &pin, bool video)
{
    const auto images = pin.value("images").toObject();
    QJsonObject image;
    for (const auto size : {"orig", "736x", "474x", "236x"}) {
        const auto candidate = images.value(size).toObject();
        if (!mediaUrl(candidate, false).isEmpty()) {
            image = candidate;
            break;
        }
    }
    QList<QJsonObject> lists{pin.value("videos").toObject().value("video_list").toObject()};
    for (const auto &page : pin.value("story_pin_data").toObject().value("pages").toArray())
        for (const auto &block : page.toObject().value("blocks").toArray())
            lists.append(block.toObject().value("video").toObject().value("video_list").toObject());

    QJsonObject media = video ? QJsonObject{} : image;
    std::tuple<bool, int, int> rank{false, -1, -1};
    for (const auto &list : lists) {
        if (!video && (!list.isEmpty() || pin.value("is_video").toBool() || pin.value("videos").isObject()))
            return {};
        for (auto entry = list.begin(); entry != list.end(); ++entry) {
            const auto file = entry.value().toObject();
            const auto url = mediaUrl(file, true);
            const auto score = std::make_tuple(QUrl(url).path().endsWith(".mp4", Qt::CaseInsensitive),
                entry.key() == "V_HLSV4" ? 2 : entry.key().contains("MOBILE") ? 0 : 1, file["width"].toInt());
            if (!url.isEmpty() && score > rank) {
                media = file;
                rank = score;
            }
        }
    }
    QString thumbnail = mediaUrl(images.value("236x").toObject(), false);
    if (thumbnail.isEmpty())
        thumbnail = mediaUrl(image, false);
    if (thumbnail.isEmpty())
        thumbnail = mediaUrl(media["thumbnail"].toObject(), false);
    const auto pinner = pin.value("pinner").toObject();
    auto preview = mediaUrl(images["736x"].toObject(), false);
    if (preview.isEmpty())
        preview = mediaUrl(images["474x"].toObject(), false);
    return {{"url", mediaUrl(media, video)}, {"thumbnail", thumbnail}, {"previewImage", preview}, {"width", media["width"].toInt()},
        {"height", media["height"].toInt()}, {"duration", media["duration"].toDouble(-1) / 1000.0},
        {"author", pinner["full_name"].toString(pinner["username"].toString())},
        {"title", pin["grid_title"].toString(pin["title"].toString())},
        {"pageUrl", "https://www.pinterest.com/pin/" + pin["id"].toString() + "/"}};
}
