#pragma once

#include <QDir>
#include <QHash>
#include <QObject>
#include <QUrl>
#include <QVariant>

/** Owns the project library and the active minimal v1 manifest. */
class ProjectStore : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QVariantList projects READ projects NOTIFY projectsChanged)
    Q_PROPERTY(QVariantMap currentProject READ currentProject NOTIFY currentProjectChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY errorMessageChanged)
    Q_PROPERTY(bool importing READ importing NOTIFY importingChanged)
    Q_PROPERTY(bool canUndo READ canUndo NOTIFY historyChanged)
    Q_PROPERTY(bool canRedo READ canRedo NOTIFY historyChanged)

public:
    /** Loads the library from the private projects directory. */
    explicit ProjectStore(const QString &projectsDirectory, QObject *parent = nullptr);

    /** Returns the projects with readable manifests. */
    QVariantList projects() const { return m_projects; }
    /** Returns the open manifest, or an empty map when no project is open. */
    QVariantMap currentProject() const { return m_currentProject; }
    /** Returns the latest failed operation's diagnostic. */
    QString errorMessage() const { return m_errorMessage; }
    /** Reports whether a file is being copied or probed. */
    bool importing() const { return m_importing; }
    /** Reports whether the open project has an edit to undo. */
    bool canUndo() const;
    /** Reports whether the open project has an edit to redo. */
    bool canRedo() const;

    /** Saves and opens a new project with the chosen workflow, canvas and status. */
    Q_INVOKABLE bool createProject(const QString &title, const QString &workflow,
                                   const QString &orientation, const QString &status);
    /** Opens the durable manifest for a project UUID. */
    Q_INVOKABLE bool openProject(const QString &id);
    /** Closes the current project. */
    Q_INVOKABLE void closeProject();
    /** Copies and probes a source before adding it to the media bin. */
    Q_INVOKABLE void importMedia(const QUrl &source);
    /** Resolves a bin asset to its private file when it is available. */
    Q_INVOKABLE QUrl assetUrl(const QString &assetId) const;
    /** Places the asset's primary streams at the timeline cursor. */
    Q_INVOKABLE bool insertAsset(const QString &assetId, qint64 atUs);
    /** Projects a bin or clip drop, including any new destination lane, without saving. */
    Q_INVOKABLE QVariantMap previewDrop(const QString &sourceId, bool fromBin, qint64 atUs,
                                         const QString &trackId, const QString &newTrack,
                                         const QVariantList &selection = {}) const;
    /** Commits the same drop projection as a single undoable timeline edit. */
    Q_INVOKABLE bool dropOnTimeline(const QString &sourceId, bool fromBin, qint64 atUs,
                                     const QString &trackId, const QString &newTrack,
                                     const QVariantList &selection = {});
    /** Projects an overwrite move without changing the saved timeline. */
    Q_INVOKABLE QVariantList previewMove(const QString &clipId, qint64 inUs, const QString &trackId) const;
    /** Moves an occurrence and its linked companion, overwriting only the destination ranges. */
    Q_INVOKABLE bool moveClip(const QString &clipId, qint64 inUs, const QString &trackId = {});
    /** Appends an empty track for the given media kind. */
    Q_INVOKABLE bool addTrack(const QString &kind);
    /** Moves a track one visible row within its media group. */
    Q_INVOKABLE bool moveTrack(const QString &trackId, int direction);
    /** Deletes a track, its own occurrences, and any links to them. */
    Q_INVOKABLE bool removeTrack(const QString &trackId);
    /** Saves a nonempty name that differs from every other displayed track name. */
    Q_INVOKABLE bool renameTrack(const QString &trackId, const QString &name);
    /** Returns the custom or numbered display name of a track. */
    Q_INVOKABLE QString trackName(const QString &trackId) const;
    /** Returns the legal positions and affected clips for an edge. */
    Q_INVOKABLE QVariantMap trimBounds(const QString &clipId, bool fromStart,
                                       const QVariantList &selection = {}) const;
    /** Trims an edge, applying the same delta to any companion sharing the edit. */
    Q_INVOKABLE bool trimClip(const QString &clipId, bool fromStart, qint64 timeUs,
                              const QVariantList &selection = {});
    /** Deletes an occurrence and its linked companion, if any. */
    Q_INVOKABLE bool removeClip(const QString &clipId);
    /** Deletes the selected occurrences and all of their linked companions. */
    Q_INVOKABLE bool removeClips(const QVariantList &selection);
    /** Returns the available link action for a selection, or an empty string. */
    Q_INVOKABLE QString clipLinkAction(const QVariantList &selection) const;
    /** Links the selection together or removes its existing common link. */
    Q_INVOKABLE bool toggleClipLink(const QVariantList &selection);
    /** Removes the occurrence's link while retaining its clips. */
    Q_INVOKABLE bool unlinkClip(const QString &clipId);
    /** Saves the previous state of the open project as a new revision. */
    Q_INVOKABLE bool undo();
    /** Saves the next previously undone state as a new revision. */
    Q_INVOKABLE bool redo();

signals:
    /** Notifies views when the project library changes. */
    void projectsChanged();
    /** Notifies views when the open project changes. */
    void currentProjectChanged();
    /** Notifies views when an error appears or clears. */
    void errorMessageChanged();
    /** Notifies views when importing starts or ends. */
    void importingChanged();
    /** Notifies views when available undo and redo operations change. */
    void historyChanged();

private:
    struct History {
        QList<QVariantMap> undo;
        QList<QVariantMap> redo;
    };

    /** Reads and validates a manifest without touching the file. */
    QVariantMap readProject(const QString &id, QString &error) const;
    /** Probes the private copy and commits the asset when it contains playable tracks. */
    void probeMedia(const QString &projectId, const QString &destination, QVariantMap asset);
    /** Atomically writes a new revision without changing the open state. */
    bool saveRevision(QVariantMap &project);
    /** Saves an edit before updating history and publishing its changes. */
    bool commitEdit(QVariantMap project);
    /** Saves a historical snapshot in the requested direction. */
    bool restoreHistory(bool forward);
    /** Publishes a durable manifest to the editor and project library. */
    void publishEdit(const QVariantMap &project);
    /** Publishes an operation's diagnostic and returns false to the caller. */
    bool fail(const QString &message);
    /** Replaces the diagnostic when its value changes. */
    void setErrorMessage(const QString &message);

    const QDir m_directory;
    QVariantList m_projects;
    QVariantMap m_currentProject;
    QString m_errorMessage;
    QHash<QString, History> m_history;
    bool m_importing = false;
};
