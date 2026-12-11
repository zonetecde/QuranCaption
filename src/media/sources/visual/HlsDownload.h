#pragma once

#include <QFutureWatcher>
#include <QUrl>
#include <atomic>
#include <memory>

/** Downloads Pinterest HLS on a worker and publishes only a completed local movie. */
class HlsDownload : public QObject
{
    Q_OBJECT
public:
    /** Connects the worker result to the owning transfer. */
    explicit HlsDownload(QObject *parent = nullptr);
    /** Stops any transfer that outlives its owner. */
    ~HlsDownload() override;
    /** Downloads a public Pinterest playlist into a new temporary project-import file. */
    void start(const QUrl &url, const QString &localDestination, const QUrl &video = {}, const QUrl &audio = {});
    /** Interrupts the request or the audio/video mux. */
    void cancel();
signals:
    /** Reports the fraction of playlist sections assembled, reserving the last step for publication. */
    void progress(qreal fraction);
    /** Reports an empty string on success or a localized error. */
    void finished(const QString &error);
private:
    QFutureWatcher<QString> m_worker;
    std::shared_ptr<std::atomic_bool> m_cancelled;
};
