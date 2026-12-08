#include "timeline/edit/Overwrite.h"
#include "timeline/edit/ClipSelection.h"

namespace ProjectData {

bool canOverwrite(const QVariantMap &project, const QHash<QString, QVariantMap> &moved,
                  const OverwriteSpans &overwritten)
{
    const auto tracks = project.value("tracks").toList();
    if (std::none_of(tracks.cbegin(), tracks.cend(), [](const QVariant &entry) {
        return entry.toMap().value("locked").toBool();
    }))
        return true;

    for (const QVariant &entry : project.value("clips").toList()) {
        const auto clip = entry.toMap();
        const QString id = clip.value("id").toString();
        const auto ranges = overwritten.constFind(clip.value("trackId").toString());
        if (moved.contains(id) || ranges == overwritten.cend())
            continue;
        const qint64 start = clip.value("inUs").toLongLong();
        const qint64 end = clip.value("outUs").toLongLong();
        const bool overlap = std::any_of(ranges->cbegin(), ranges->cend(), [start, end](const Span &range) {
            return range.first < end && start < range.second;
        });
        if (overlap && editableTargets(project, id).isEmpty())
            return false;
    }
    return true;
}

}
