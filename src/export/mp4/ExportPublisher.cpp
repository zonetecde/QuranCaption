#include "ExportJob.h"
#include "export/OutputFile.h"

#include <QFile>
#include <QThread>

namespace {

/** Streams the finished file without loading the complete MP4 into memory. */
bool transfer(QFile &source, QIODevice &target)
{
    QByteArray buffer(1024 * 1024, Qt::Uninitialized);
    while (!QThread::currentThread()->isInterruptionRequested()) {
        const qint64 count = source.read(buffer.data(), buffer.size());
        if (count < 0 || (count > 0 && target.write(buffer.constData(), count) != count))
            return false;
        if (count == 0)
            return true;
    }
    return false;
}

/** Preserves any existing local destination until a complete copy is ready. */
bool writeDestination(const QString &temporaryFile, const QUrl &destination)
{
    QFile source(temporaryFile);
    if (!source.open(QIODevice::ReadOnly))
        return false;
    return OutputFile::write(destination, [&source](QIODevice &target) {
        return transfer(source, target);
    }, [] {
        return !QThread::currentThread()->isInterruptionRequested();
    });
}

}

void ExportJob::publish(const QString &temporaryFile)
{
    const auto written = std::make_shared<bool>(false);
    auto *writer = QThread::create([temporaryFile, destination = m_destination, stage = m_stage, written] {
        *written = writeDestination(temporaryFile, destination);
    });
    m_writer = writer;
    writer->setParent(this);
    connect(writer, &QThread::finished, this, [this, writer, written] {
        m_writer = nullptr;
        writer->deleteLater();
        if (*written) {
            finish({}, m_destination);
        } else if (m_canceling) {
            finish();
        } else {
            m_retryStage = m_stage;
            finish(qtTrId("editor.export.publishError"));
        }
    });
    emit stateChanged();
    writer->start();
}
