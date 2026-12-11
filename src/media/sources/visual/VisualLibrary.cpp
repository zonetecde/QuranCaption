#include "VisualLibrary.h"
#include "VisualRenditions.h"
#include "app/UserSettings.h"
#include <QNetworkReply>
#include <QStandardPaths>

VisualLibrary::VisualLibrary(UserSettings *settings, QObject *parent) : QAbstractListModel(parent), m_settings(settings)
{
    m_cache.setCacheDirectory(QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + "/visual-pages");
    m_cache.setMaximumCacheSize(32 * 1024 * 1024);
    connect(settings, &UserSettings::mediaKeysChanged, this, [this] {
        if (m_query.provider == "pexels" || m_query.provider == "pixabay")
            restart();
    });
}

int VisualLibrary::rowCount(const QModelIndex &parent) const { return parent.isValid() ? 0 : int(m_items.size()); }

QVariant VisualLibrary::data(const QModelIndex &index, int role) const
{
    return role == Qt::UserRole && index.isValid() ? m_items.value(index.row()) : QVariant{};
}

QHash<int, QByteArray> VisualLibrary::roleNames() const { return {{Qt::UserRole, "sourceItem"}}; }

void VisualLibrary::search(const QString &provider, const QString &text, const QVariantMap &filters)
{
    if (provider != "pinterest" && provider != "pexels" && provider != "pixabay")
        return;
    if (m_query.provider == provider && m_query.text == text.trimmed() && m_query.filters == filters)
        return;
    m_query = {provider, text.trimmed(), filters};
    restart();
}

void VisualLibrary::restart()
{
    cancel();
    beginResetModel();
    m_items.clear();
    endResetModel();
    m_seen.clear();
    m_visited.clear();
    m_cursors.clear();
    m_queue.clear();
    m_buffer.clear();
    m_targetCount = 0;
    m_status.clear();
    if (m_query.provider != "pinterest" && m_settings->mediaKey(m_query.provider).isEmpty()) {
        m_status = "connect";
        emit changed();
        return;
    }
    const auto type = m_query.filters.value("type", "video").toString();
    const QString first = m_query.provider == "pinterest" ? "" : "1";
    if (type != "photo")
        m_cursors.insert("video", first);
    if (type != "video")
        m_cursors.insert("photo", first);
    loadMore();
}

void VisualLibrary::loadMore()
{
    if (busy() || !more())
        return;
    if (rowCount() >= m_targetCount)
        m_targetCount = rowCount() + 10;
    m_busy = true;
    m_status.clear();
    emit changed();
    fetchNext();
}

void VisualLibrary::cancel()
{
    if (!m_busy)
        return;
    delete m_renditions;
    m_renditions = nullptr;
    if (m_reply) {
        disconnect(m_reply, nullptr, this, nullptr);
        m_reply->abort();
        m_reply->deleteLater();
        m_reply = nullptr;
    }
    m_queue.clear();
    m_busy = false;
    m_status = "cancelled";
    emit changed();
}

void VisualLibrary::acceptPage(const QString &type, const VisualPage &page)
{
    m_visited.insert(type + ":" + m_cursors.value(type));
    if (page.next.isEmpty() || m_visited.contains(type + ":" + page.next))
        m_cursors.remove(type);
    else
        m_cursors[type] = page.next;
    for (const auto &value : page.items) {
        const auto item = value.toMap();
        const auto key = item.value("name").toString();
        if (!m_seen.contains(key) && visualMatches(item, m_query.filters)) {
            m_seen.insert(key);
            m_buffer.append(value);
        }
    }
}

void VisualLibrary::revealBuffered()
{
    const int count = qMin(m_targetCount - rowCount(), int(m_buffer.size()));
    if (count <= 0)
        return;
    beginInsertRows({}, rowCount(), rowCount() + count - 1);
    for (int i = 0; i < count; ++i)
        m_items.append(m_buffer.takeFirst());
    endInsertRows();
}
