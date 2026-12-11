#pragma once

#include "VisualProvider.h"
#include <QAbstractListModel>
#include <QNetworkAccessManager>
#include <QNetworkDiskCache>
#include <QSet>

class UserSettings;
class VisualRenditions;

/** Browses stock media without inserting or downloading project assets. */
class VisualLibrary : public QAbstractListModel
{
    Q_OBJECT
    Q_PROPERTY(QVariantList items READ items NOTIFY changed)
    Q_PROPERTY(bool busy READ busy NOTIFY changed)
    Q_PROPERTY(bool more READ more NOTIFY changed)
    Q_PROPERTY(QString status READ status NOTIFY changed)
public:
    /** Connects provider requests to the shared credential store. */
    explicit VisualLibrary(UserSettings *settings, QObject *parent = nullptr);
    /** Returns the number of matching sources for the gallery. */
    int rowCount(const QModelIndex &parent = {}) const override;
    /** Exposes the complete source at a gallery row. */
    QVariant data(const QModelIndex &index, int role) const override;
    /** Names the QML delegate's source role. */
    QHash<int, QByteArray> roleNames() const override;
    /** Returns the matching items from the pages loaded so far. */
    QVariantList items() const { return m_items; }
    /** Reports whether a page is being fetched. */
    bool busy() const { return m_busy; }
    /** Reports whether another page can be requested. */
    bool more() const { return !m_buffer.isEmpty() || !m_cursors.isEmpty(); }
    /** Returns the current status key for the localized search controls. */
    QString status() const { return m_status; }
    /** Resolves a canvas size to its orientation filter. */
    Q_INVOKABLE QString orientation(int width, int height) const { return visualOrientation(width, height); }
    /** Starts a new search when the source, terms or effective filters change. */
    Q_INVOKABLE void search(const QString &provider, const QString &text, const QVariantMap &filters);
    /** Reveals the next ten matching items, fetching provider pages as needed. */
    Q_INVOKABLE void loadMore();
    /** Cancels an outstanding request while keeping loaded results. */
    Q_INVOKABLE void cancel();
signals:
    /** Updates the grid and search controls. */
    void changed();
private:
    /** Clears results and resets the cursors for the current search. */
    void restart();
    /** Fetches the next pending media type in this bounded batch. */
    void fetchNext();
    /** Buffers matching, previously unseen source IDs and advances the cursor. */
    void acceptPage(const QString &type, const VisualPage &page);
    /** Publishes buffered rows up to this batch's target without resetting the grid. */
    void revealBuffered();
    /** Caches verified public metadata and completes the current batch. */
    void finishPage(const QString &type, const QNetworkCacheMetaData &entry, const VisualPage &page);
    UserSettings *m_settings;
    QNetworkAccessManager m_network;
    QNetworkDiskCache m_cache;
    QNetworkReply *m_reply = nullptr;
    VisualRenditions *m_renditions = nullptr;
    VisualQuery m_query;
    QMap<QString, QString> m_cursors;
    QStringList m_queue;
    QVariantList m_items;
    QVariantList m_buffer;
    int m_targetCount = 0;
    QSet<QString> m_seen;
    QSet<QString> m_visited;
    QString m_status;
    bool m_busy = false;
};
