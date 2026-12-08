#pragma once

#include <QDir>
#include <QUrl>
#include <QVariant>

/** Provides managed project storage for the edit session. */
class ProjectRepository
{
public:
    /** Resolves paths relative to the private projects directory. */
    explicit ProjectRepository(const QString &directory) : m_directory(directory) {}

    /** Lists candidate UUIDs that have a manifest. */
    QStringList projectIds() const;
    /** Creates and persists a new project with the requested options. */
    QVariantMap create(const QString &title, const QString &workflow, const QString &orientation,
                       const QString &status, QString &error) const;
    /** Loads and validates a project manifest by UUID. */
    QVariantMap load(const QString &id, QString &error) const;
    /** Validates and atomically saves the next revision of the project. */
    QString save(const QVariantMap &project) const;
    /** Resolves a managed asset with the existing private-directory checks. */
    QUrl assetUrl(const QVariantMap &project, const QString &assetId) const;
    /** Returns the private base path used by media import and editor settings. */
    const QDir &directory() const { return m_directory; }

private:
    const QDir m_directory;
};
