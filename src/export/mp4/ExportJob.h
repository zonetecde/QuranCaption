#pragma once

#include <QObject>
#include <QPointer>
#include <QUrl>

#include <memory>

class Mp4Encoder;
class QMediaPlayer;
class QTemporaryDir;
class QThread;
struct CompositionPlan;

/** Owns the private MP4 through encoding, verification, publication and retry. */
class ExportJob final : public QObject
{
    Q_OBJECT

public:
    /** Requests interruption before releasing active resources. */
    ~ExportJob() override;
    /** Encodes and verifies a plan on its own temporary file. */
    void start(const CompositionPlan &input, const QUrl &destination);
    /** Reuses the verified private file for a publication attempt. */
    void publishPrepared(const QUrl &destination);
    /** Cancels active stages that support interruption. */
    void cancel();
    /** Indicates whether the job is in progress. */
    bool running() const { return bool(m_stage); }
    /** Indicates whether the verified file is being copied. */
    bool publishing() const { return !m_writer.isNull(); }
    /** Indicates whether the job can stop without interrupting an Android document write. */
    bool cancelAvailable() const;
    /** Reports whether a verified file is available to publish. */
    bool hasPrepared() const { return bool(m_retryStage); }
    /** Discards the private output when the request revision is no longer applicable. */
    void clearPrepared();

signals:
    /** Reports progress along the encoding pass. */
    void progressChanged(double value);
    /** Reports publication and cancellation transitions. */
    void stateChanged();
    /** Reports a single final result after the active resources have been released. */
    void finished(const QString &errorMessage, const QUrl &output);

private:
    /** Reopens the temporary file and checks the recording against the plan. */
    void verify(const QString &temporaryFile, qint64 expectedUs, double fps);
    /** Copies the verified file to its local or Android document destination. */
    void publish(const QString &temporaryFile);
    /** Clears the active stage and publishes the translated outcome to the controller. */
    void finish(const QString &errorMessage = {}, const QUrl &output = {});

    std::shared_ptr<QTemporaryDir> m_stage;
    std::shared_ptr<QTemporaryDir> m_retryStage;
    QPointer<Mp4Encoder> m_encoder;
    QPointer<QMediaPlayer> m_probe;
    QPointer<QThread> m_writer;
    QUrl m_destination;
    bool m_canceling = false;
};
