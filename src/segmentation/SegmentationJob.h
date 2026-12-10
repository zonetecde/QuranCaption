#pragma once

#include "subtitles/edit/AlignmentProposal.h"
#include <QObject>
#include <memory>

class AlignmentProvider;
class ProjectStore;
class UserSettings;
struct AlignmentRun;

/** Owns a cancellable audio mix, provider request and revision-bound review. */
class SegmentationJob : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QString stage READ stage NOTIFY changed)
    Q_PROPERTY(QString message READ message NOTIFY changed)
    Q_PROPERTY(QVariantList preview READ preview NOTIFY changed)
    Q_PROPERTY(int conflictCount READ conflictCount NOTIFY changed)
    Q_PROPERTY(bool localAvailable READ localAvailable CONSTANT)
    Q_PROPERTY(bool hasCloudToken READ hasCloudToken NOTIFY cloudTokenChanged)
    Q_PROPERTY(QString cloudTokenError READ cloudTokenError NOTIFY cloudTokenChanged)

public:
    /** Connects the job to the active editor project. */
    SegmentationJob(ProjectStore &store, UserSettings &settings, QObject *parent);
    /** Cancels outstanding work when leaving the QML engine. */
    ~SegmentationJob() override;
    /** Reports which actions the review dialog can perform. */
    QString stage() const { return m_stage; }
    /** Returns the provider status or last error. */
    QString message() const { return m_message; }
    /** Returns resolved text and timing for each proposed cue. */
    QVariantList preview() const { return m_preview; }
    /** Counts existing Qur'an clips that must be replaced for this proposal. */
    int conflictCount() const { return int(m_proposal.conflicts.size()); }
    /** Reports whether this build has a local provider. */
    bool localAvailable() const;
    /** Reports whether the current user's credential is available for cloud requests. */
    bool hasCloudToken() const;
    /** Describes the last credential store failure to the token editor. */
    QString cloudTokenError() const;
    /** Saves the edited token to the user's settings file. */
    Q_INVOKABLE void saveCloudToken(const QString &token);
    /** Mixes a snapshot of the timeline before starting the selected provider. */
    Q_INVOKABLE void start(bool local, const QVariantMap &options = {});
    /** Discards the pending request or proposal. */
    Q_INVOKABLE void cancel();
    /** Commits the reviewed cues together. */
    Q_INVOKABLE bool apply(bool replaceConflicts = false);

signals:
    /** Refreshes the token status without exposing the credential to the view. */
    void cloudTokenChanged();
    /** Closes the editor only once the credential has been written successfully. */
    void cloudTokenSaved();
    /** Notifies the dialog of a job or proposal change. */
    void changed();

private:
    /** Starts inference when the asynchronous mix has completed. */
    void align(bool local);
    /** Publishes one consistent job state. */
    void setState(const QString &stage, const QString &message = {})
    {
        m_stage = stage;
        m_message = message;
        emit changed();
    }
    /** Detaches callbacks, cancels work and releases temporary audio. */
    void release();

    ProjectStore &m_store;
    std::shared_ptr<AlignmentRun> m_run;
    AlignmentProvider *m_provider = nullptr;
    AlignmentProposal m_proposal;
    QVariantList m_preview;
    QString m_stage = "idle";
    QString m_message;
    UserSettings &m_settings;
    QString m_cloudTokenError;
};
