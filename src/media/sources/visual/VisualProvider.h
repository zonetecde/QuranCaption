#pragma once

#include <QJsonObject>
#include <QNetworkCacheMetaData>
#include <QNetworkRequest>
#include <QVariantMap>

struct VisualQuery {
    QString provider;
    QString text;
    QVariantMap filters;
};

struct VisualPage {
    bool valid = false;
    QVariantList items;
    QString next;
};

constexpr int VisualPageSize = 24;

/** Builds a single provider request for a photo or video cursor. */
QNetworkRequest visualRequest(const VisualQuery &query, const QString &type, const QString &cursor, const QString &key);
/** Describes a cacheable JSON page using only public query parameters. */
QNetworkCacheMetaData visualCacheEntry(const VisualQuery &query, const QString &type, const QString &cursor);
/** Reads one provider response and extracts only importable originals and public credits. */
VisualPage visualPage(const VisualQuery &query, const QString &type, const QString &cursor, const QByteArray &body);
/** Returns the orientation represented by known pixel dimensions. */
QString visualOrientation(int width, int height);
/** Applies orientation, duration and short-edge resolution to the selected rendition. */
bool visualMatches(const QVariantMap &item, const QVariantMap &filters);
/** Extracts a verified public Pinterest rendition. */
QVariantMap pinterestItem(const QJsonObject &pin, bool video);
/** Extracts a downloadable Pexels or Pixabay rendition and its actual dimensions. */
QVariantMap stockItem(const QString &provider, const QJsonObject &entry, bool video);
/** Accepts HTTPS media and page URLs on the provider's domain. */
QString visualUrl(const QString &url, const QString &domain);
