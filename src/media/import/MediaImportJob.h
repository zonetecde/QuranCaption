#pragma once

#include <QObject>
#include <QUrl>
#include <QVariant>
#include <functional>

class EditSession;
class QThread;

/** Owns the asynchronous copy and probe of one private media asset. */
class MediaImportJob : public QObject
{
    Q_OBJECT

public:
    /** Uses the active edit session only to acquire and publish project data. */
    explicit MediaImportJob(EditSession &session) : m_session(session) {}
    /** Waits for the copy worker to release its private file before teardown. */
    ~MediaImportJob() override;
    /** Enriches a probed asset's pending project transaction before its single commit. */
    using Publish = std::function<bool(QVariantMap &, const QVariantMap &)>;
    /** Starts an import for the active project if no import is running. */
    void start(const QUrl &source, const QString &relocateId = {}, Publish publish = {});
    /** Reports whether a file is being copied or probed. */
    bool isRunning() const { return m_running; }

signals:
    void runningChanged();

private:
    /** Starts a media probe after the copy has been promoted. */
    void probeMedia(const QString &projectId, const QString &destination, QVariantMap asset, const QSize &stillSize);
    /** Returns the current ID without retaining a stale snapshot. */
    QVariant projectId() const;

    EditSession &m_session;
    Publish m_publish;
    QThread *m_writer = nullptr;
    QString m_unpublishedFile;
    bool m_running = false;
};
