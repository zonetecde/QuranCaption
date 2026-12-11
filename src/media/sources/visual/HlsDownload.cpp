#include "HlsDownload.h"
#include "HlsTransfer.h"
#include <QCoreApplication>
#include <QtConcurrentRun>

HlsDownload::HlsDownload(QObject *parent) : QObject(parent)
{
    connect(&m_worker, &QFutureWatcher<QString>::progressValueChanged, this, [this](int value) {
        if (m_worker.progressMaximum() > 0) emit progress(qreal(value) / m_worker.progressMaximum());
    });
    connect(&m_worker, &QFutureWatcher<QString>::finished, this, [this] {
        emit finished(*m_cancelled ? qtTrId("visual.hlsCancelled") : m_worker.result());
    });
}

HlsDownload::~HlsDownload() { cancel(); }

void HlsDownload::start(const QUrl &url, const QString &localDestination, const QUrl &video, const QUrl &audio)
{
    if (m_worker.isRunning())
        return;
    m_cancelled = std::make_shared<std::atomic_bool>(false);
    m_worker.setFuture(QtConcurrent::run([url, localDestination, video, audio, flag = m_cancelled](QPromise<QString> &promise) {
        promise.addResult(downloadHls(url, localDestination, video, audio, *flag, promise));
    }));
}

void HlsDownload::cancel()
{
    if (m_cancelled)
        *m_cancelled = true;
}
