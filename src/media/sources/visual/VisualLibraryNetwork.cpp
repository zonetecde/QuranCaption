#include "VisualLibrary.h"
#include "VisualRenditions.h"
#include "app/UserSettings.h"
#include <QDateTime>
#include <QJsonArray>
#include <QJsonDocument>
#include <QNetworkReply>

namespace {
constexpr int ResponseLimit = 8 * 1024 * 1024;

/** Maps HTTP errors to actionable states without including private URLs or response bodies. */
QString requestError(int code, bool failed, const QString &provider, const QByteArray &body)
{
    if (code == 429)
        return "quota";
    const bool invalidPixabayKey = provider == "pixabay" && code == 400 && body.left(256).toLower().contains("api key");
    if (provider != "pinterest" && (code == 401 || code == 403 || invalidPixabayKey))
        return "key";
    if (failed)
        return code ? "service" : "network";
    return {};
}
}

void VisualLibrary::fetchNext()
{
    if (!m_busy || m_reply || m_renditions)
        return;
    revealBuffered();
    if (rowCount() >= m_targetCount || m_cursors.isEmpty() || !m_status.isEmpty()) {
        m_busy = false;
        emit changed();
        return;
    }
    if (m_queue.isEmpty())
        m_queue = m_cursors.keys();
    const QString type = m_queue.takeFirst(), cursor = m_cursors.value(type);
    const auto entry = visualCacheEntry(m_query, type, cursor);
    if (m_cache.metaData(entry.url()).expirationDate() > QDateTime::currentDateTimeUtc()) {
        const std::unique_ptr<QIODevice> data(m_cache.data(entry.url()));
        const auto saved = data ? QJsonDocument::fromJson(data->readAll()).object() : QJsonObject{};
        if (saved["items"].isArray()) {
            acceptPage(type, {true, saved["items"].toArray().toVariantList(), saved["next"].toString()});
            QMetaObject::invokeMethod(this, &VisualLibrary::fetchNext, Qt::QueuedConnection);
            return;
        }
    }
    m_reply = m_network.get(visualRequest(m_query, type, cursor, m_settings->mediaKey(m_query.provider)));
    auto data = std::make_shared<QByteArray>();
    m_reply->setReadBufferSize(128 * 1024);
    connect(m_reply, &QIODevice::readyRead, this, [this, data] {
        data->append(m_reply->readAll());
        if (data->size() > ResponseLimit)
            m_reply->abort();
    });
    connect(m_reply, &QNetworkReply::finished, this, [this, type, cursor, data, entry] {
        auto *reply = m_reply;
        m_reply = nullptr;
        reply->deleteLater();
        const auto code = reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        m_status = requestError(code, reply->error() != QNetworkReply::NoError, m_query.provider, *data);
        VisualPage page;
        if (m_status.isEmpty() && data->size() <= ResponseLimit)
            page = visualPage(m_query, type, cursor, *data);
        if (page.valid && m_query.provider == "pinterest" && type == "video") {
            m_renditions = new VisualRenditions(std::move(page), [this, type, entry](VisualPage verified) {
                m_renditions->deleteLater();
                m_renditions = nullptr;
                finishPage(type, entry, verified);
            }, this);
            m_renditions->resolve();
            return;
        }
        finishPage(type, entry, page);
    });
}

void VisualLibrary::finishPage(const QString &type, const QNetworkCacheMetaData &entry, const VisualPage &page)
{
    if (!page.valid) {
        if (m_status.isEmpty())
            m_status = "service";
        m_queue.clear();
    } else {
        if (auto *device = m_cache.prepare(entry)) {
            const QJsonObject saved{{"items", QJsonArray::fromVariantList(page.items)}, {"next", page.next}};
            device->write(QJsonDocument(saved).toJson(QJsonDocument::Compact));
            m_cache.insert(device);
        }
        acceptPage(type, page);
    }
    fetchNext();
}
