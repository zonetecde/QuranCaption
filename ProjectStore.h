#pragma once

#include <QDir>
#include <QObject>
#include <QVariant>

/** Owns the project library and the active minimal v1 manifest. */
class ProjectStore : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QVariantList projects READ projects NOTIFY projectsChanged)
    Q_PROPERTY(QVariantMap currentProject READ currentProject NOTIFY currentProjectChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY errorMessageChanged)

public:
    /** Loads the library from the private projects directory. */
    explicit ProjectStore(const QString &projectsDirectory, QObject *parent = nullptr);

    /** Returns the projects with readable manifests. */
    QVariantList projects() const { return m_projects; }
    /** Returns the open manifest, or an empty map when no project is open. */
    QVariantMap currentProject() const { return m_currentProject; }
    /** Returns the latest failed operation's diagnostic. */
    QString errorMessage() const { return m_errorMessage; }

    /** Saves and opens a new project with the chosen workflow, canvas and status. */
    Q_INVOKABLE bool createProject(const QString &title, const QString &workflow,
                                   const QString &orientation, const QString &status);
    /** Opens the durable manifest for a project UUID. */
    Q_INVOKABLE bool openProject(const QString &id);
    /** Closes the current project. */
    Q_INVOKABLE void closeProject();

signals:
    /** Notifies views when the project library changes. */
    void projectsChanged();
    /** Notifies views when the open project changes. */
    void currentProjectChanged();
    /** Notifies views when an error appears or clears. */
    void errorMessageChanged();

private:
    /** Reads and validates a manifest without touching the file. */
    QVariantMap readProject(const QString &id, QString &error) const;
    /** Publishes an operation's diagnostic and returns false to the caller. */
    bool fail(const QString &message);
    /** Replaces the diagnostic when its value changes. */
    void setErrorMessage(const QString &message);

    const QDir m_directory;
    QVariantList m_projects;
    QVariantMap m_currentProject;
    QString m_errorMessage;
};
