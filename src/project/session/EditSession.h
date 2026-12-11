#pragma once

#include "ProjectHistory.h"
#include "project/document/ProjectDocument.h"
#include "project/storage/ProjectRepository.h"

#include <QObject>

/** Owns the editable document and publishes only durable project revisions. */
class EditSession : public QObject
{
    Q_OBJECT

public:
    /** Opens the private project library without activating a project. */
    explicit EditSession(const QString &directory);
    /** Returns the current project snapshot without copying it. */
    const QVariantMap &currentProject() const { return m_document.manifest(); }
    /** Returns the readable projects in catalog order. */
    QVariantList projects() const { return m_projects; }
    /** Returns the latest failed operation's diagnostic. */
    QString errorMessage() const { return m_errorMessage; }
    /** Resolves project paths and durable documents through the same repository. */
    const ProjectRepository &repository() const { return m_repository; }

    /** Creates and activates a new project. */
    bool createProject(const QString &title, const QString &workflow, const QString &orientation, const QString &status);
    /** Reopens the persisted project, invalidating history if it changed externally. */
    bool openProject(const QString &id);
    /** Clears the active project and keeps the library. */
    void closeProject();
    /** Persists the edit and records it as one undoable command. */
    bool commitEdit(QVariantMap project);
    /** Reports whether a snapshot is available in the requested history direction. */
    bool canRestore(bool forward) const;
    /** Applies undo or redo, validating and persisting the result before publishing. */
    bool restoreHistory(bool forward);
    /** Reports the failure and returns false to a command caller. */
    bool fail(const QString &message);
    /** Publishes every nonempty diagnostic and clears a previous failure when needed. */
    void setErrorMessage(const QString &message);

signals:
    void projectsChanged();
    void currentProjectChanged();
    /** Notifies consumers of the editor snapshot when the change affects more than tab navigation. */
    void projectContentChanged();
    void historyChanged();
    void errorMessageChanged();

private:
    /** Advances the document revision and writes it through the repository. */
    bool saveRevision(QVariantMap &project);
    /** Updates the library and editor after a successful write. */
    void publishEdit(const QVariantMap &project);

    const ProjectRepository m_repository;
    ProjectDocument m_document;
    ProjectHistory m_history;
    QVariantList m_projects;
    QString m_errorMessage;
};
