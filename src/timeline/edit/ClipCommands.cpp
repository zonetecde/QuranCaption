#include "timeline/edit/ClipCommands.h"
#include "project/session/EditSession.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/ClipLinks.h"

#include <QSet>

namespace ProjectData {

bool canEditClips(const EditSession &session, const QVariantList &selection)
{
    return !editableTargets(session.currentProject(), selection.value(0).toString(), selection).isEmpty();
}

bool removeClip(EditSession &session, const QString &clipId)
{
    return removeClips(session, {clipId});
}

bool removeClips(EditSession &session, const QVariantList &selection)
{
    auto project = session.currentProject();
    const auto targets = editableTargets(project, selection.value(0).toString(), selection);
    if (targets.isEmpty())
        return session.fail(qtTrId("editor.timeline.error"));

    const auto clips = project.value("clips").toList();
    QSet<QString> removed;
    for (const qsizetype index : targets)
        removed.insert(clips[index].toMap().value("id").toString());
    if (!eraseClips(project, removed))
        return session.fail(qtTrId("editor.timeline.trackLocked"));
    return session.commitEdit(project);
}

}
