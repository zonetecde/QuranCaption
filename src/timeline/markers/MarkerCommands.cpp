#include "timeline/markers/MarkerCommands.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "project/storage/ManifestV1.h"

namespace ProjectData {

bool saveMarker(EditSession &session, const QString &markerId, qint64 timeUs, const QString &name)
{
    auto project = session.currentProject();
    auto markers = project.value("markers").toList();
    const qsizetype index = indexOfId(markers, markerId);
    if (timeUs < 0 || timeUs > maxJsonInteger || (!markerId.isEmpty() && index < 0))
        return session.fail(qtTrId("editor.timeline.error"));

    auto marker = markers.value(index).toMap();
    marker["timeUs"] = timeUs;
    marker["name"] = name;
    if (index < 0) {
        marker["id"] = newId();
        markers.append(marker);
    } else {
        markers[index] = marker;
    }
    project["markers"] = std::move(markers);
    return session.commitEdit(std::move(project));
}

bool removeMarker(EditSession &session, const QString &markerId)
{
    auto project = session.currentProject();
    auto markers = project.value("markers").toList();
    const qsizetype index = indexOfId(markers, markerId);
    if (index < 0)
        return session.fail(qtTrId("editor.timeline.error"));

    markers.removeAt(index);
    project["markers"] = std::move(markers);
    return session.commitEdit(std::move(project));
}

}
