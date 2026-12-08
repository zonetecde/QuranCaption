#pragma once

#include <QObject>
#include <QUrl>

#include <memory>

class ExportJob;
class ProjectStore;
struct CompositionPlan;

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
    bool running() const;
    /** Indicates that the validated file is being copied to its destination. */
    bool publishing() const;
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
    /** Captures the requested timeline range and resolves its sources. */
    CompositionPlan plan(qint64 inUs, qint64 outUs) const;
    /** Publishes the job result after updating whether the candidate can be reused. */
    void finish(const QString &errorMessage, const QUrl &output = {});

    ProjectStore &m_store;
    std::unique_ptr<ExportJob> m_job;
    QString m_projectId;
    qint64 m_revision = -1;
    qint64 m_rangeInUs = -1;
    qint64 m_rangeOutUs = -1;
    QUrl m_output;
    QString m_errorMessage;
    double m_progress = 0;
};
