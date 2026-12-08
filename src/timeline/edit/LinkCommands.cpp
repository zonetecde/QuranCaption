#include "timeline/edit/LinkCommands.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/ClipLinks.h"

#include <QSet>

namespace ProjectData {

QString clipLinkAction(const EditSession &session, const QVariantList &selection)
{
    const QString first = selection.value(0).toString();
    const auto targets = editableTargets(session.currentProject(), first, selection);
    const auto clips = session.currentProject().value("clips").toList();
    if (targets.size() < 2 || std::any_of(targets.cbegin(), targets.cend(), [&clips](qsizetype index) {
        return !clips[index].toMap().contains("assetId");
    }))
        return {};
    const auto links = session.currentProject().value("avLinks").toList();
    const qsizetype link = linkIndex(links, first);
    return link >= 0 && linkMembers(links[link].toMap()).size() == targets.size() ? "unlink" : "link";
}

bool toggleClipLink(EditSession &session, const QVariantList &selection)
{
    const QString action = clipLinkAction(session, selection);
    const QString first = selection.value(0).toString();
    if (action == "unlink")
        return unlinkClip(session, first);
    if (action.isEmpty())
        return false;

    auto project = session.currentProject();
    const auto clips = project.value("clips").toList();
    QVariantList members;
    const auto targets = editTargets(project, first, selection);
    for (const qsizetype index : targets)
        members.append(clips[index].toMap().value("id"));
    auto links = project.value("avLinks").toList();
    links.removeIf([&members](const QVariant &entry) {
        const auto linked = linkMembers(entry.toMap());
        return std::any_of(linked.cbegin(), linked.cend(), [&members](const QVariant &id) {
            return members.contains(id);
        });
    });
    links.append(QVariantMap{{"id", newId()}, {"clipIds", members}});
    project["avLinks"] = std::move(links);
    return session.commitEdit(project);
}

bool unlinkClip(EditSession &session, const QString &clipId)
{
    auto project = session.currentProject();
    if (editableTargets(project, clipId).isEmpty())
        return session.fail(qtTrId("editor.timeline.trackLocked"));
    auto links = project.value("avLinks").toList();
    const qsizetype index = linkIndex(links, clipId);
    if (index < 0)
        return session.fail(qtTrId("editor.timeline.error"));
    links.removeAt(index);
    project["avLinks"] = links;
    return session.commitEdit(project);
}

}
