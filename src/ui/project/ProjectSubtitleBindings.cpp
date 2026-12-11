#include "ProjectStore.h"
#include "timeline/edit/SubtitleAudio.h"

bool ProjectStore::canBindSubtitles(const QVariantList &selection) const
{
    return !ProjectData::subtitleBindingTarget(m_session.currentProject(), selection).isEmpty();
}

bool ProjectStore::bindSubtitles(const QVariantList &selection)
{
    auto project = m_session.currentProject();
    const auto audioId = ProjectData::subtitleBindingTarget(project, selection);
    if (audioId.isEmpty())
        return false;

    auto clips = project.value("clips").toList();
    for (auto &entry : clips) {
        auto clip = entry.toMap();
        const auto id = clip.value("id");
        if (id != audioId && !clip.contains("audioClipId") && selection.contains(id)) {
            clip["audioClipId"] = audioId;
            entry = std::move(clip);
        }
    }
    project["clips"] = std::move(clips);
    return m_session.commitEdit(std::move(project));
}

bool ProjectStore::canUnbindSubtitles(const QString &clipId) const
{
    return ProjectData::canUnbindSubtitles(m_session.currentProject(), clipId);
}

bool ProjectStore::unbindSubtitles(const QString &clipId)
{
    auto project = m_session.currentProject();
    if (!ProjectData::canUnbindSubtitles(project, clipId))
        return false;
    const auto audioId = ProjectData::boundAudioId(project, clipId);
    auto clips = project.value("clips").toList();
    for (auto &entry : clips) {
        auto clip = entry.toMap();
        if (clip.value("audioClipId") == audioId) {
            clip.remove("audioClipId");
            entry = std::move(clip);
        }
    }
    project["clips"] = std::move(clips);
    return m_session.commitEdit(std::move(project));
}
