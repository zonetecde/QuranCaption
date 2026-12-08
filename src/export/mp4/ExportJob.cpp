#include "ExportJob.h"
#include "Mp4Encoder.h"

#include <QDir>
#include <QMediaPlayer>
#include <QTemporaryDir>
#include <QThread>

#include <utility>

ExportJob::~ExportJob()
{
    if (m_writer)
        m_writer->requestInterruption();
    if (m_encoder) {
        m_encoder->disconnect(this);
        m_encoder->cancel();
        delete m_encoder;
    }
}

bool ExportJob::cancelAvailable() const
{
    return running() && !m_canceling && (!publishing() || m_destination.isLocalFile());
}

void ExportJob::clearPrepared()
{
    m_retryStage.reset();
}

void ExportJob::publishPrepared(const QUrl &destination)
{
    m_canceling = false;
    m_destination = destination;
    m_stage = std::move(m_retryStage);
    emit progressChanged(1);
    publish(m_stage->filePath("video.mp4"));
}

void ExportJob::start(const CompositionPlan &input, const QUrl &destination)
{
    m_destination = destination;
    m_canceling = false;
    m_retryStage.reset();
    m_stage = std::make_shared<QTemporaryDir>(QDir::temp().filePath("qurancaption-export-XXXXXX"));
    if (!m_stage->isValid()) {
        finish(qtTrId("editor.export.destinationError"));
        return;
    }
    auto *encoder = new Mp4Encoder(this);
    m_encoder = encoder;
    const QString temporaryFile = m_stage->filePath("video.mp4");

    connect(encoder, &Mp4Encoder::progressChanged, this, [this](double value) {
        emit progressChanged(value);
    });
    connect(encoder, &Mp4Encoder::finished, this, [this, encoder, temporaryFile, input](const QString &errorId) {
        m_encoder = nullptr;
        encoder->deleteLater();
        if (m_canceling)
            finish();
        else if (errorId.isEmpty())
            verify(temporaryFile, input.durationUs, input.fps);
        else
            finish(qtTrId(errorId.toUtf8().constData()));
    });
    emit progressChanged(0);
    emit stateChanged();
    encoder->start(input.segments, QUrl::fromLocalFile(temporaryFile), input.clips, input.canvas, input.fps,
                   input.background);
}

void ExportJob::cancel()
{
    if (!cancelAvailable())
        return;
    if (m_writer) {
        m_canceling = true;
        m_writer->requestInterruption();
        emit stateChanged();
        return;
    }
    if (m_encoder) {
        m_canceling = true;
        m_encoder->cancel();
        emit stateChanged();
        return;
    }
    finish();
}

void ExportJob::finish(const QString &errorMessage, const QUrl &output)
{
    if (m_probe) {
        auto *player = m_probe.data();
        m_probe = nullptr;
        player->setSource({});
        player->deleteLater();
    }
    m_stage.reset();
    emit finished(errorMessage, output);
}
