#pragma once

#include <QObject>
#include <QPointer>
#include <QUrl>

#include <memory>

class Mp4Encoder;
class ProjectStore;
class QMediaPlayer;
class QTemporaryDir;
class QThread;

/** Publishes a verified MP4 from a snapshot of the editor timeline. */
class Mp4Export : public QObject
{
    Q_OBJECT
    Q_PROPERTY(bool available READ available NOTIFY availableChanged)
    Q_PROPERTY(bool running READ running NOTIFY stateChanged)
    Q_PROPERTY(bool publishing READ publishing NOTIFY stateChanged)
    Q_PROPERTY(bool retryAvailable READ retryAvailable NOTIFY stateChanged)
    Q_PROPERTY(bool cancelAvailable READ cancelAvailable NOTIFY stateChanged)
    Q_PROPERTY(double progress READ progress NOTIFY progressChanged)
    Q_PROPERTY(QUrl output READ output NOTIFY stateChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY stateChanged)

public:
    /** Follows the active project for export eligibility. */
    explicit Mp4Export(ProjectStore &store, QObject *parent = nullptr);
    /** Stops any unfinished encoding or pending publication. */
    ~Mp4Export() override;

    /** Indicates that this timeline can be exported by the current profile. */
    bool available() const;
    /** Indicates that this instance owns an active export. */
    bool running() const { return bool(m_stage); }
    /** Indicates that the validated file is being copied to its destination. */
    bool publishing() const { return !m_writer.isNull(); }
    /** Reports whether the current project revision has a verified private MP4. */
    bool retryAvailable() const;
    /** Allows cancellation where the selected destination can remain intact. */
    bool cancelAvailable() const;
    /** Returns the completed portion of the encoding pass. */
    double progress() const { return m_progress; }
    /** Returns the file or document URI from a successful publication. */
    QUrl output() const { return m_output; }
    /** Returns the latest export failure, if any. */
    QString errorMessage() const { return m_errorMessage; }

    /** Encodes and verifies a private MP4 before a destination is chosen. */
    Q_INVOKABLE void prepare();
    /** Prepares a verified private MP4 for a nonempty half-open sequence range. */
    Q_INVOKABLE void prepareRange(qint64 inUs, qint64 outUs);
    /** Checks whether the verified candidate matches the given range or the full timeline (-1, -1). */
    Q_INVOKABLE bool isPreparedRange(qint64 inUs, qint64 outUs) const;
    /** Starts encoding or retries publishing the verified project snapshot. */
    Q_INVOKABLE void start(const QUrl &destination);
    /** Publishes a half-open sequence range, starting at time zero in the output. */
    Q_INVOKABLE void startRange(const QUrl &destination, qint64 inUs, qint64 outUs);
    /** Cancels encoding, verification, or an atomic local copy. */
    Q_INVOKABLE void cancel();

signals:
    /** Reports changes to the timeline's export eligibility. */
    void availableChanged();
    /** Reports job and publication state changes. */
    void stateChanged();
    /** Reports changes to encoding progress. */
    void progressChanged();

private:
    /** Starts an export with an optional publication destination. */
    void begin(const QUrl &destination, bool prepareOnly, qint64 inUs, qint64 outUs);
    /** Reopens the completed temporary file and checks its streams and duration. */
    void verify(const QString &temporaryFile, qint64 expectedUs, double fps);
    /** Copies a verified file to its local or Android document destination. */
    void publish(const QString &temporaryFile);
    /** Clears the active job and publishes the translated outcome to the editor. */
    void finish(const QString &errorMessage = {});

    ProjectStore &m_store;
    std::shared_ptr<QTemporaryDir> m_stage;
    std::shared_ptr<QTemporaryDir> m_retryStage;
    QString m_projectId;
    qint64 m_revision = -1;
    qint64 m_rangeInUs = -1;
    qint64 m_rangeOutUs = -1;
    QPointer<Mp4Encoder> m_encoder;
    QPointer<QMediaPlayer> m_probe;
    QPointer<QThread> m_writer;
    QUrl m_destination;
    QUrl m_output;
    QString m_errorMessage;
    double m_progress = 0;
    bool m_canceling = false;
};
