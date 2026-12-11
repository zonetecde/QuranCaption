#include "VisualProvider.h"
#include <QCryptographicHash>
#include <QDateTime>
#include <QHttpHeaders>
#include <QJsonArray>
#include <QJsonDocument>
#include <QUrlQuery>

QNetworkCacheMetaData visualCacheEntry(const VisualQuery &query, const QString &type, const QString &cursor)
{
    const auto publicUrl = visualRequest(query, type, cursor, {}).url().toEncoded();
    QNetworkCacheMetaData entry;
    entry.setUrl(QUrl("https://visual-cache.invalid/v2/" + QCryptographicHash::hash(publicUrl, QCryptographicHash::Sha256).toHex()));
    entry.setExpirationDate(QDateTime::currentDateTimeUtc().addSecs(query.provider == "pinterest" ? 900 : 86400));
    QHttpHeaders headers;
    headers.append(QHttpHeaders::WellKnownHeader::ContentType, "application/json");
    entry.setHeaders(headers);
    return entry;
}

QNetworkRequest visualRequest(const VisualQuery &query, const QString &type, const QString &cursor, const QString &key)
{
    const bool video = type == "video";
    const auto orientation = query.filters.value("orientation", "all").toString();
    const int resolution = query.filters.value("resolution").toInt();
    QUrlQuery args;
    QUrl url;
    QNetworkRequest request;
    request.setRawHeader("User-Agent", "QuranCaption/4");
    if (query.provider == "pinterest") {
        const QString term = query.text.isEmpty() ? QStringLiteral("nature landscapes") : query.text;
        const QString scope = video ? "videos" : "pins";
        const QJsonObject options{{"query", term}, {"scope", scope}, {"page_size", VisualPageSize},
            {"bookmarks", cursor.isEmpty() ? QJsonArray{} : QJsonArray{cursor}}};
        const QJsonDocument data(QJsonObject{{"options", options}, {"context", QJsonObject{}}});
        url = QUrl("https://www.pinterest.com/resource/BaseSearchResource/get/");
        args.addQueryItem("source_url", "/search/" + scope + "/?q=" + QString::fromLatin1(QUrl::toPercentEncoding(term)));
        args.addQueryItem("data", QString::fromUtf8(data.toJson(QJsonDocument::Compact)));
        request.setRawHeader("X-Pinterest-PWS-Handler", "www/[username]/search/pins.js");
        request.setRawHeader("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36");
    } else {
        args.addQueryItem("page", cursor);
        args.addQueryItem("per_page", QString::number(VisualPageSize));
        if (query.provider == "pixabay") {
            url = QUrl(video ? "https://pixabay.com/api/videos/" : "https://pixabay.com/api/");
            args.addQueryItem("key", key);
            args.addQueryItem("q", query.text);
            if (!video) {
                args.addQueryItem("image_type", "photo");
                if (orientation == "portrait" || orientation == "landscape")
                    args.addQueryItem("orientation", orientation == "portrait" ? "vertical" : "horizontal");
            }
            if (resolution > 0) {
                args.addQueryItem("min_width", QString::number(resolution));
                args.addQueryItem("min_height", QString::number(resolution));
            }
        } else {
            const QString prefix = video ? "https://api.pexels.com/v1/videos/" : "https://api.pexels.com/v1/";
            url = QUrl(prefix + (query.text.isEmpty() ? (video ? "popular" : "curated") : "search"));
            request.setRawHeader("Authorization", key.toUtf8());
            if (!query.text.isEmpty()) {
                args.addQueryItem("query", query.text);
                if (orientation != "all")
                    args.addQueryItem("orientation", orientation);
                if (video && resolution > 0)
                    args.addQueryItem("size", resolution >= 2160 ? "large" : resolution >= 1080 ? "medium" : "small");
            } else if (video) {
                if (resolution > 0) {
                    args.addQueryItem("min_width", QString::number(resolution));
                    args.addQueryItem("min_height", QString::number(resolution));
                }
                const auto duration = query.filters.value("duration", "all").toString();
                if (duration == "medium" || duration == "long")
                    args.addQueryItem("min_duration", duration == "medium" ? "15" : "30");
                if (duration == "short" || duration == "medium")
                    args.addQueryItem("max_duration", duration == "short" ? "15" : "30");
            }
        }
    }
    url.setQuery(args.query(QUrl::FullyEncoded).replace('+', "%2B"), QUrl::StrictMode);
    request.setUrl(url);
    request.setTransferTimeout(20000);
    // Public Pinterest search redirects to a regional HTTPS domain.
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, query.provider == "pinterest"
        ? QNetworkRequest::NoLessSafeRedirectPolicy : QNetworkRequest::SameOriginRedirectPolicy);
    return request;
}
