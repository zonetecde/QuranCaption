#include "LinkDownloader.h"
#include "LinkArguments.h"
#include "LinkDownload.h"

#include <QCoreApplication>
#include <QFile>

namespace {
struct Result {
    QString error;
    QVariantMap source;
    /** Removes the unclaimed staged file if cancellation or teardown races with completion. */
    ~Result()
    {
        const auto path = source.value("localFile").toString();
        if (!path.isEmpty()) QFile::remove(path);
    }
};
}

LinkDownloader::~LinkDownloader()
{
    if (m_worker) {
        m_canceled->store(true);
        m_worker->wait();
    }
}

void LinkDownloader::start(const QString &projectId, const QString &url, const QVariantMap &options)
{
    if (busy() || projectId.isEmpty()) return;
    m_projectId = projectId;
    m_progress = -1;
    m_status.clear();
    auto arguments = LinkArguments::build(url, options, &m_error);
    if (arguments.isEmpty()) {
        emit changed();
        return;
    }
    const auto canceled = std::make_shared<std::atomic_bool>(false);
    const auto result = std::make_shared<Result>();
    m_canceled = canceled;
    m_status = qtTrId("media.link.preparing");
    const auto report = [this, canceled](const QString &status, double progress) {
        QMetaObject::invokeMethod(this, [this, canceled, status, progress] {
            if (m_canceled != canceled || *canceled) return;
            m_status = status;
            m_progress = progress;
            emit changed();
        }, Qt::QueuedConnection);
    };
    m_worker = QThread::create([arguments, options, result, canceled, report] {
        result->source = LinkDownload::fetch(arguments, options, *canceled, &result->error, report);
    });
    m_worker->setParent(this);
    connect(m_worker, &QThread::finished, this, [this, result, canceled, projectId] {
        m_worker->deleteLater();
        m_worker = nullptr;
        m_canceled.reset();
        m_status.clear();
        m_progress = -1;
        if (!*canceled) {
            m_error = result->error;
            if (!result->source.isEmpty()) {
                auto source = std::move(result->source);
                result->source.clear();
                emit ready(projectId, source);
            }
        }
        emit changed();
    });
    m_worker->start();
    emit changed();
}

void LinkDownloader::cancel()
{
    if (!m_canceled) return;
    m_canceled->store(true);
    m_status = qtTrId("media.link.canceling");
    emit changed();
}
