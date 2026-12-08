#pragma once

#include <QVariant>

/** Keeps one undo and redo stack per openable project. */
class ProjectHistory
{
public:
    /** Reads the snapshot in the requested direction without changing history. */
    QVariantMap candidate(const QString &id, bool forward) const;
    /** Records a successful new edit and clears the previous redo branch. */
    void record(const QString &id, const QVariantMap &previous);
    /** Moves the current snapshot to the opposite stack after a successful restore. */
    void advance(const QString &id, bool forward, const QVariantMap &previous);
    /** Clears snapshots when a project file has been modified externally. */
    void forget(const QString &id) { m_projects.remove(id); }

private:
    struct Stacks {
        QList<QVariantMap> undo;
        QList<QVariantMap> redo;
    };
    QHash<QString, Stacks> m_projects;
};
