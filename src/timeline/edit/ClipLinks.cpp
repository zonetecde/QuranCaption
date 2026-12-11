#include "ClipLinks.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/SubtitleAudio.h"

namespace ProjectData {

QVariantList linkMembers(const QVariantMap &link)
{
    if (link.contains("clipIds"))
        return link.value("clipIds").toList();
    return {link.value("audioClipId"), link.value("videoClipId")};
}

QVariantList linksWithCopies(const QVariantList &originalLinks, const QHash<QString, QString> &copies,
                            QVariantList links)
{
    for (const auto &entry : originalLinks) {
        auto link = entry.toMap();
        const auto members = linkMembers(link);
        if (!std::all_of(members.cbegin(), members.cend(), [&copies](const QVariant &member) {
            return copies.contains(member.toString());
        }))
            continue;
        link["id"] = newId();
        if (link.contains("clipIds")) {
            QVariantList copiedMembers;
            for (const QVariant &member : members)
                copiedMembers.append(copies.value(member.toString()));
            link["clipIds"] = copiedMembers;
        } else {
            link["videoClipId"] = copies.value(link.value("videoClipId").toString());
            link["audioClipId"] = copies.value(link.value("audioClipId").toString());
        }
        links.append(link);
    }
    return links;
}

qsizetype linkIndex(const QVariantList &links, const QString &clipId)
{
    for (qsizetype index = 0; index < links.size(); ++index) {
        if (linkMembers(links[index].toMap()).contains(clipId))
            return index;
    }
    return -1;
}

bool eraseClips(QVariantMap &project, const QSet<QString> &removed)
{
    if (removed.isEmpty())
        return true;
    auto clips = project.value("clips").toList();
    clips.removeIf([&removed](const QVariant &entry) {
        return removed.contains(entry.toMap().value("id").toString());
    });
    AudioCuts cuts;
    for (const auto &id : removed)
        cuts.insert(id, {{0, 0}, {}});
    if (!applyAudioCuts(project, clips, cuts))
        return false;
    QVariantList links;
    const auto originalLinks = project.value("avLinks").toList();
    for (const auto &entry : originalLinks) {
        auto link = entry.toMap();
        auto members = linkMembers(link);
        members.removeIf([&removed](const QVariant &id) { return removed.contains(id.toString()); });
        if (members.size() < 2)
            continue;
        if (link.contains("clipIds"))
            link["clipIds"] = members;
        links.append(link);
    }
    project["clips"] = std::move(clips);
    if (project.contains("avLinks"))
        project["avLinks"] = std::move(links);
    return true;
}

}
