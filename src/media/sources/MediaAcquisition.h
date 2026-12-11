#pragma once

#include "SourcePlacement.h"
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QPointer>
#include <QTemporaryDir>
#include <QFile>
#include <QVariantMap>
#include <memory>

class ProjectStore;
class HlsDownload;

/** Owns the project-scoped transfer from a source to the ordinary private media importer. */
class MediaAcquisition : public QObject
{
    Q_OBJECT
    Q_PROPERTY(bool busy READ busy NOTIFY changed)
    Q_PROPERTY(qreal progress READ progress NOTIFY changed)
    Q_PROPERTY(QVariantMap review READ review NOTIFY changed)
    Q_PROPERTY(QVariantMap pendingVisual READ pendingVisual NOTIFY changed)
public:
    /** Cancels pending work when the active project changes. */
    explicit MediaAcquisition(ProjectStore &store, QObject *parent);
    ~MediaAcquisition() override;
    /** Reports whether a project owns an outstanding import. */
    bool busy() const { return !m_projectId.isEmpty(); }
    /** Returns the downloaded fraction, or -1 during an indeterminate phase. */
    qreal progress() const { return m_progress; }
    /** Returns the pending confirmation details for a timed recording. */
    QVariantMap review() const { return m_review; }
    /** Exposes the visual library row while it is downloading or being copied to the bin. */
    QVariantMap pendingVisual() const { return SourcePlacement::isVisual(m_source) ? m_source : QVariantMap{}; }
    /** Previews the visual provider's estimated duration on the selected timeline lane. */
    Q_INVOKABLE QVariantMap previewDrop(const QVariantMap &source, qint64 atUs, const QString &trackId,
                                        const QString &newTrack) const;
    /** Captures the drop position and destination for placement after the private import. */
    Q_INVOKABLE void acquireForDrop(const QVariantMap &source, qint64 atUs, const QString &trackId, const QString &newTrack);
    /** Captures the playhead for recitations, or requests a bin-only download at -1. */
    Q_INVOKABLE void acquire(const QVariantMap &source, qint64 atUs = -1);
    /** Confirms the currently displayed cue batch, including any listed conflicts. */
    Q_INVOKABLE void confirm();
    /** Drops pending downloads, review or unpublished copies. */
    Q_INVOKABLE void cancel();
    /** Accepts a completed desktop downloader file, taking responsibility for cleanup. */
    void acceptFile(const QString &projectId, const QVariantMap &source);
    /** Persists a library filter in the current project. */
    Q_INVOKABLE bool setFilter(const QString &key, const QVariant &value);
signals:
    void changed();
private:
    /** Starts a bin import, recording or visual drop in the current project. */
    void start(const QVariantMap &source, qint64 atUs, const SourcePlacement::Drop &drop);
    /** Downloads the original into a private staging directory. */
    void download();
    /** Hands the completed file to the shared copy/probe/commit pipeline. */
    void publish(const QString &path);
    /** Releases staged files and returns the panel to its idle state. */
    void reset();
    /** Reports an error on the current project and cleans up the transfer. */
    void fail(const QString &message);
    ProjectStore &m_store;
    QNetworkAccessManager m_network;
    QPointer<QNetworkReply> m_reply;
    HlsDownload *m_hls = nullptr;
    std::unique_ptr<QTemporaryDir> m_directory;
    QFile m_output;
    QString m_externalFile, m_projectId;
    QStringList m_conflicts;
    QVariantMap m_source, m_review;
    SourcePlacement::Drop m_drop;
    qint64 m_atUs = -1;
    qreal m_progress = -1;
    quint64 m_serial = 0;
    bool m_importing = false;
};
