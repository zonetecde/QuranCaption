#include "ProjectHistory.h"

QVariantMap ProjectHistory::candidate(const QString &id, bool forward) const
{
    const auto history = m_projects.constFind(id);
    if (history == m_projects.constEnd())
        return {};
    const auto &snapshots = forward ? history->redo : history->undo;
    return snapshots.isEmpty() ? QVariantMap{} : snapshots.constLast();
}

void ProjectHistory::record(const QString &id, const QVariantMap &previous)
{
    auto &history = m_projects[id];
    history.undo.append(previous);
    history.redo.clear();
}

void ProjectHistory::advance(const QString &id, bool forward, const QVariantMap &previous)
{
    auto &history = m_projects[id];
    auto &from = forward ? history.redo : history.undo;
    auto &to = forward ? history.undo : history.redo;
    from.removeLast();
    to.append(previous);
}
