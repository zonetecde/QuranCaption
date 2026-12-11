#include "EditSession.h"

#include "project/document/TimelineQueries.h"
#include "project/document/TimelineTypes.h"

using namespace ProjectData;

/** Keeps editor presentation changes from rebuilding the composition and timeline. */
static bool presentationOnly(QVariantMap before, QVariantMap after)
{
    if ((before.value("segmentationMode") == after.value("segmentationMode")
         && before.value("mediaFilters") == after.value("mediaFilters"))
        || before.value("id") != after.value("id"))
        return false;
    for (const auto key : {"segmentationMode", "mediaFilters"}) {
        before.remove(key);
        after.remove(key);
    }
    before.insert("revision", after.value("revision"));
    return before == after;
}

EditSession::EditSession(const QString &directory) : m_repository(directory)
{
    for (const QString &id : m_repository.projectIds()) {
        QString error;
        const QVariantMap project = m_repository.load(id, error);
        if (!project.isEmpty())
            m_projects.append(project);
        else if (m_errorMessage.isEmpty())
            m_errorMessage = error;
    }
}

bool EditSession::createProject(const QString &title, const QString &workflow,
                                const QString &orientation, const QString &status)
{
    QString error;
    const QVariantMap project = m_repository.create(title, workflow, orientation, status, error);
    if (project.isEmpty())
        return fail(error);
    publishEdit(project);
    return true;
}

bool EditSession::openProject(const QString &id)
{
    QString error;
    const QVariantMap project = m_repository.load(id, error);
    if (project.isEmpty())
        return fail(error);
    setErrorMessage({});
    if (currentProject() != project) {
        const qsizetype index = indexOfId(m_projects, id);
        if (index >= 0 && m_projects[index].toMap() != project) {
            m_history.forget(id);
            m_projects[index] = project;
            emit projectsChanged();
        }
        m_document.replace(project);
        emit currentProjectChanged();
        emit projectContentChanged();
        emit historyChanged();
    }
    return true;
}

void EditSession::closeProject()
{
    setErrorMessage({});
    if (currentProject().isEmpty())
        return;
    m_document.replace({});
    emit currentProjectChanged();
    emit projectContentChanged();
    emit historyChanged();
}

bool EditSession::canRestore(bool forward) const
{
    return !m_history.candidate(m_document.id(), forward).isEmpty();
}

bool EditSession::saveRevision(QVariantMap &project)
{
    if (m_document.revision() == maxJsonInteger)
        return fail(qtTrId("project.error.save"));
    project["revision"] = m_document.revision() + 1;
    const QString error = m_repository.save(project);
    return error.isEmpty() || fail(error);
}

bool EditSession::commitEdit(QVariantMap project)
{
    const QString id = m_document.id();
    if (id.isEmpty() || project.value("id").toString() != id
        || project.value("revision").toLongLong() != m_document.revision())
        return fail(qtTrId("editor.timeline.error"));
    if (project == currentProject()) {
        setErrorMessage({});
        return true;
    }
    if (!saveRevision(project))
        return false;
    m_history.record(id, currentProject());
    publishEdit(project);
    return true;
}

bool EditSession::restoreHistory(bool forward)
{
    const QString id = m_document.id();
    auto project = m_history.candidate(id, forward);
    if (project.isEmpty() || !saveRevision(project))
        return false;
    m_history.advance(id, forward, currentProject());
    publishEdit(project);
    return true;
}

void EditSession::publishEdit(const QVariantMap &project)
{
    const bool presentationChange = presentationOnly(currentProject(), project);
    const qsizetype index = indexOfId(m_projects, project.value("id").toString());
    if (index < 0)
        m_projects.prepend(project);
    else
        m_projects[index] = project;
    m_document.replace(project);
    setErrorMessage({});
    emit projectsChanged();
    emit currentProjectChanged();
    if (!presentationChange)
        emit projectContentChanged();
    emit historyChanged();
}

bool EditSession::fail(const QString &message)
{
    setErrorMessage(message);
    return false;
}

void EditSession::setErrorMessage(const QString &message)
{
    if (m_errorMessage == message && message.isEmpty())
        return;
    m_errorMessage = message;
    emit errorMessageChanged();
}
