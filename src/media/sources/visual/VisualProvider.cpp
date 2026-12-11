#include "VisualProvider.h"
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QRegularExpression>

QString visualUrl(const QString &value, const QString &domain)
{
    const QUrl url(value, QUrl::StrictMode);
    return url.isValid() && url.scheme() == "https" && url.port() == -1 && url.userInfo().isEmpty()
        && (url.host() == domain || url.host().endsWith("." + domain)) ? value : QString{};
}

QString visualOrientation(int width, int height)
{
    if (width <= 0 || height <= 0)
        return "all";
    if (width == height)
        return "square";
    return width > height ? "landscape" : "portrait";
}

bool visualMatches(const QVariantMap &item, const QVariantMap &filters)
{
    const int width = item.value("width").toInt(), height = item.value("height").toInt();
    const QString orientation = filters.value("orientation", "all").toString();
    if (orientation != "all" && orientation != visualOrientation(width, height))
        return false;
    if (qMin(width, height) < filters.value("resolution").toInt())
        return false;
    const auto duration = filters.value("duration", "all").toString();
    if (duration == "all" || filters.value("type") == "photo")
        return true;
    const auto seconds = item.value("duration", -1).toDouble();
    if (item.value("type") != "video" || seconds <= 0)
        return false;
    return duration == (seconds < 15 ? "short" : seconds < 30 ? "medium" : "long");
}

VisualPage visualPage(const VisualQuery &query, const QString &type, const QString &cursor, const QByteArray &body)
{
    const QJsonObject root = QJsonDocument::fromJson(body).object();
    const bool pinterest = query.provider == "pinterest", video = type == "video";
    const auto response = root["resource_response"].toObject();
    const QJsonValue rows = pinterest ? response["data"].toObject().value("results")
        : query.provider == "pixabay" ? root.value("hits") : root.value(video ? "videos" : "photos");
    VisualPage page;
    if (!rows.isArray())
        return page;
    page.valid = true;
    static const QRegularExpression safeId("^[a-zA-Z0-9_-]{1,128}$");
    for (const auto &row : rows.toArray()) {
        const auto entry = row.toObject();
        auto item = pinterest ? pinterestItem(entry, video) : stockItem(query.provider, entry, video);
        const auto id = entry.value("id").toVariant().toString();
        if (item.value("url").toString().isEmpty() || !safeId.match(id).hasMatch())
            continue;
        const QString suffix = QFileInfo(QUrl(item.value("url").toString()).path()).suffix().toLower();
        const bool hls = pinterest && video && suffix == "m3u8";
        const auto ext = video ? QStringLiteral("mp4")
            : QStringList{"png","webp","gif","jpeg"}.contains(suffix) ? suffix : QStringLiteral("jpg");
        item.insert("provider", query.provider);
        item.insert("sourceId", id);
        item.insert("type", type);
        item.insert("hls", hls);
        item.insert("name", query.provider + "-" + type + "-" + id + "." + ext);
        page.items.append(item);
    }
    if (pinterest) {
        const auto next = response["bookmark"].toString();
        if (next != "-end-" && next != cursor)
            page.next = next;
    } else if (root["totalHits"].toInt() > cursor.toInt() * VisualPageSize
               || !root["next_page"].toString().isEmpty()
               || root["total_results"].toInt() > cursor.toInt() * VisualPageSize) {
        page.next = QString::number(cursor.toInt() + 1);
    }
    return page;
}
