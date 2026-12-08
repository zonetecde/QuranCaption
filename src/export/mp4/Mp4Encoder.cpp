#include "Mp4Encoder.h"
#include "qt/QtEncodeJob.h"

#ifdef Q_OS_WIN
#include "ffmpeg/Mp4OfflineExport.h"
#endif

#include <QThread>

#include <memory>

Mp4Encoder::Mp4Encoder(QObject *parent) : QObject(parent)
{
}

Mp4Encoder::~Mp4Encoder()
{
    if (m_thread) {
        m_thread->requestInterruption();
        m_thread->wait();
    }
}

void Mp4Encoder::start(const QList<Mp4Segment> &segments, const QUrl &temporaryOutput, const QVariantList &clips,
                       const QSize &canvas, double fps, const QColor &background)
{
    if (m_thread)
        return;
    if (segments.isEmpty()) {
        emit finished(QStringLiteral("editor.export.readError"));
        return;
    }

    const auto result = std::make_shared<QString>();
    m_thread = QThread::create([this, result, segments, temporaryOutput, clips, canvas, fps, background] {
        /** Posts worker progress back to the editor thread. */
        const auto reportProgress = [this](double progress) {
            QMetaObject::invokeMethod(this, [this, progress] {
                if (!m_cancelled)
                    emit progressChanged(progress);
            }, Qt::QueuedConnection);
        };
#ifdef Q_OS_WIN
        if (encodeOfflineMp4(segments, temporaryOutput, clips, canvas, fps, background, reportProgress)
            || QThread::currentThread()->isInterruptionRequested())
            return;
        reportProgress(0);
#endif
        QtEncodeJob job(temporaryOutput, segments, clips, canvas, fps, background, reportProgress);
        *result = job.encode();
    });
    m_thread->setParent(this);
    connect(m_thread, &QThread::finished, this, [this, result] {
        const QString error = m_cancelled ? QStringLiteral("editor.export.cancelled") : *result;
        if (error.isEmpty())
            emit progressChanged(1);
        emit finished(error);
    });
    m_thread->start();
}

void Mp4Encoder::cancel()
{
    if (m_thread) {
        m_cancelled = true;
        m_thread->requestInterruption();
    }
}
