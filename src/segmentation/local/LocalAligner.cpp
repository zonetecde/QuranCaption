#include "LocalAligner.h"
#include "LocalRuntime.h"
#include <QThread>

LocalAligner::~LocalAligner()
{
    cancel();
    if (m_worker) m_worker->wait();
}

void LocalAligner::start(const QString &wavPath)
{
    cancel();
    if (m_worker) m_worker->wait();
    auto generation = m_generation;
    m_worker.reset(QThread::create([this, wavPath, generation] {
        const auto report = [this, generation](const QString &message) {
            QMetaObject::invokeMethod(this, [this, generation, message] {
                if (m_generation == generation) emit progress(message);
            }, Qt::QueuedConnection);
        };
        QString error;
        const auto cues = LocalRuntime::align(wavPath, &error, report);
        QMetaObject::invokeMethod(this, [this, generation, error, cues] {
            if (m_generation != generation) return;
            if (error.isEmpty()) emit finished(cues);
            else emit failed(error);
        }, Qt::QueuedConnection);
    }));
    m_worker->start();
}

void LocalAligner::cancel()
{
    ++m_generation;
    if (m_worker) m_worker->requestInterruption();
}
