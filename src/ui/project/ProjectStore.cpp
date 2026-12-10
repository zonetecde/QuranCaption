#include "ProjectStore.h"

#include "project/canvas/CanvasPolicy.h"

#include "project/document/TimelineQueries.h"

ProjectStore::ProjectStore(const QString &projectsDirectory, QObject *parent)
    : QObject(parent), m_session(projectsDirectory), m_import(m_session)
{
    connect(&m_session, &EditSession::projectsChanged, this, &ProjectStore::projectsChanged);
    connect(&m_session, &EditSession::currentProjectChanged, this, &ProjectStore::currentProjectChanged);
    connect(&m_session, &EditSession::historyChanged, this, &ProjectStore::historyChanged);
    connect(&m_session, &EditSession::errorMessageChanged, this, &ProjectStore::errorMessageChanged);
    connect(&m_import, &MediaImportJob::runningChanged, this, &ProjectStore::importingChanged);
}

bool ProjectStore::createProject(const QString &title, const QString &workflow,
                                 const QString &orientation, const QString &status)
{
    return m_session.createProject(title, workflow, orientation, status);
}

bool ProjectStore::openProject(const QString &id)
{
    return m_session.openProject(id);
}

void ProjectStore::closeProject()
{
    m_session.closeProject();
}

void ProjectStore::importMedia(const QUrl &source)
{
    m_import.start(source);
}

QUrl ProjectStore::assetUrl(const QString &assetId) const
{
    return m_session.repository().assetUrl(m_session.currentProject(), assetId);
}

bool ProjectStore::canUndo() const { return m_session.canRestore(false); }
bool ProjectStore::canRedo() const { return m_session.canRestore(true); }
bool ProjectStore::undo() { return m_session.restoreHistory(false); }
bool ProjectStore::redo() { return m_session.restoreHistory(true); }

QVariantMap ProjectStore::canvasOffer() const
{
    const auto &project = m_session.currentProject();
    return project.value("canvasOfferAnswered").toBool() ? QVariantMap{} : CanvasPolicy::offer(project);
}

bool ProjectStore::answerCanvasOffer(bool match)
{
    const auto proposed = canvasOffer();
    if (proposed.isEmpty())
        return false;
    auto updated = m_session.currentProject();
    updated["canvasOfferAnswered"] = true;
    if (match)
        updated["canvas"] = proposed;
    return m_session.commitEdit(std::move(updated));
}

bool ProjectStore::markSubtitleReviewed(const QString &clipId)
{
    auto project = m_session.currentProject();
    auto clips = project.value("clips").toList();
    const auto index = ProjectData::indexOfId(clips, clipId);
    if (index < 0)
        return false;
    auto clip = clips.at(index).toMap();
    if (!clip.contains("reviewIssue") || clip.value("trackId") != project.value("quranTrackId"))
        return false;
    if (clip.value("reviewed").toBool())
        return true;
    clip["reviewed"] = true;
    clips[index] = clip;
    project["clips"] = clips;
    return m_session.commitEdit(std::move(project));
}

bool ProjectStore::setCanvasBackground(const QColor &background)
{
    if (m_session.currentProject().isEmpty() || !background.isValid() || background.alpha() != 255)
        return false;
    auto canvas = m_session.currentProject().value("canvas").toMap();
    const QString rgb = background.name(QColor::HexRgb);
    if (canvas.value("background").toString() == rgb)
        return true;
    canvas["background"] = rgb;
    auto updated = m_session.currentProject();
    updated["canvas"] = canvas;
    return m_session.commitEdit(std::move(updated));
}
