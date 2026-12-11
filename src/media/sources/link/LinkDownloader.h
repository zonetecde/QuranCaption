#pragma once

#include <QObject>
#include <QThread>
#include <QVariantMap>
#include <atomic>
#include <memory>

/** Coordinates one cancelable, project-scoped desktop link import. */
class LinkDownloader : public QObject
{
    Q_OBJECT
    Q_PROPERTY(bool busy READ busy NOTIFY changed)
    Q_PROPERTY(QString projectId MEMBER m_projectId NOTIFY changed)
    Q_PROPERTY(QString status MEMBER m_status NOTIFY changed)
    Q_PROPERTY(QString error MEMBER m_error NOTIFY changed)
    Q_PROPERTY(double progress MEMBER m_progress NOTIFY changed)
public:
    /** Creates the link import service without acquiring tools until the first request. */
    explicit LinkDownloader(QObject *parent = nullptr) : QObject(parent) {}
    /** Stops any active network request and external process before destroying the service. */
    ~LinkDownloader() override;
    /** Reports whether an acquisition or download is still in progress. */
    bool busy() const { return m_worker != nullptr; }
    /** Starts a single download for its originating project. */
    Q_INVOKABLE void start(const QString &projectId, const QString &url, const QVariantMap &options);
    /** Requests cancellation and discards any result awaiting publication. */
    Q_INVOKABLE void cancel();

signals:
    /** Notifies views of progress, activity and diagnostics. */
    void changed();
    /** Transfers ownership of the staged localFile to the receiving project import service. */
    void ready(QString projectId, QVariantMap source);

private:
    QThread *m_worker = nullptr;
    std::shared_ptr<std::atomic_bool> m_canceled;
    QString m_projectId, m_status, m_error;
    double m_progress = -1;
};
