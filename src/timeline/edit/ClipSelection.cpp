#include "ClipSelection.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipLinks.h"

namespace ProjectData {

QList<qsizetype> editTargets(const QVariantMap &project, const QString &clipId, const QVariantList &selection)
{
    const auto clips = project.value("clips").toList();
    const auto links = project.value("avLinks").toList();
    QList<qsizetype> targets;
    QSet<QString> seen;
    auto representatives = selection;
    representatives.prepend(clipId);
    for (const auto &entry : representatives) {
        const QString id = entry.toString();
        if (seen.contains(id))
            continue;
        auto members = linkMembers(links.value(linkIndex(links, id)).toMap());
        members.removeAll(id);
        members.prepend(id);
        for (const auto &member : members) {
            if (!member.isValid() || seen.contains(member.toString()))
                continue;
            const qsizetype index = indexOfId(clips, member.toString());
            if (index < 0)
                return {};
            seen.insert(member.toString());
            targets.append(index);
        }
    }
    return targets;
}

QList<qsizetype> withBoundSubtitles(const QVariantList &clips, QList<qsizetype> targets)
{
    QSet<QString> selected;
    for (const auto index : std::as_const(targets))
        selected.insert(clips[index].toMap().value("id").toString());
    for (qsizetype i = 0; i < clips.size(); ++i) {
        const auto clip = clips[i].toMap();
        if (selected.contains(clip.value("audioClipId").toString())
            && !selected.contains(clip.value("id").toString()))
            targets.append(i);
    }
    return targets;
}

QList<qsizetype> independentCutTargets(const QVariantList &clips, QList<qsizetype> targets, bool keepAnchor)
{
    QSet<QString> selected;
    for (const auto index : std::as_const(targets))
        selected.insert(clips[index].toMap().value("id").toString());
    const auto anchor = keepAnchor ? targets.value(0, -1) : -1;
    targets.removeIf([&](qsizetype index) {
        return index != anchor && selected.contains(clips[index].toMap().value("audioClipId").toString());
    });
    return targets;
}

QList<qsizetype> moveTargets(const QVariantMap &project, const QString &clipId, const QVariantList &selection)
{
    const auto clips = project.value("clips").toList();
    const auto tracks = project.value("tracks").toList();
    const auto targets = withBoundSubtitles(clips, editableTargets(project, clipId, selection));
    for (const auto index : targets)
        if (isLocked(tracks, clips[index].toMap().value("trackId").toString()))
            return {};
    return targets;
}

QList<qsizetype> editableTargets(const QVariantMap &project, const QString &clipId,
                                 const QVariantList &selection)
{
    const auto targets = editTargets(project, clipId, selection);
    const auto tracks = project.value("tracks").toList();
    const auto clips = project.value("clips").toList();
    for (const qsizetype index : targets) {
        if (isLocked(tracks, clips[index].toMap().value("trackId").toString()))
            return {};
    }
    return targets;
}

}
