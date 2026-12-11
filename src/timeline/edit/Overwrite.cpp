#include "Overwrite.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipLinks.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/ClipSlice.h"
#include "timeline/edit/DropPlanner.h"
#include "timeline/edit/SubtitleAudio.h"

namespace ProjectData {

MovePlan overwriteClips(const QVariantMap &project, const QHash<QString, QVariantMap> &moved,
                        OverwriteSpans overwritten)
{
    for (auto &spans : overwritten)
        std::sort(spans.begin(), spans.end());
    const auto clips = project.value("clips").toList();
    const auto links = project.value("avLinks").toList();
    MovePlan result;
    const QByteArray revision = "overwrite:" + project.value("revision").toByteArray();
    QSet<QString> keptIds;
    QHash<QString, QList<QVariantMap>> rightParts;
    AudioCuts cuts;
    for (const auto &entry : clips) {
        const auto clip = entry.toMap();
        const QString id = clip.value("id").toString();
        if (moved.contains(id)) {
            result.clips.append(moved.value(id));
            keptIds.insert(id);
            continue;
        }

        const qint64 in = clip.value("inUs").toLongLong();
        const qint64 out = clip.value("outUs").toLongLong();
        const QList<Span> spans = overwritten.value(clip.value("trackId").toString());
        if (spans.isEmpty()) {
            result.clips.append(entry);
            keptIds.insert(id);
            continue;
        }
        const bool media = clip.contains("assetId");
        const qint64 minimum = media ? minimumClipUs : 1;
        QList<Span> remaining;
        qint64 cursor = in;
        for (const auto &[start, end] : spans) {
            if (end <= cursor)
                continue;
            if (start >= out)
                break;
            if (start - cursor >= minimum)
                remaining.append({cursor, start});
            cursor = end;
        }
        if (out - cursor >= minimum)
            remaining.append({cursor, out});

        const bool changedAudioBounds = media && (remaining.size() != 1 || remaining.first() != Span{in, out});
        if (changedAudioBounds)
            cuts.insert(id, {{in, out}, {}});
        for (const auto &[start, end] : remaining) {
            if (start == in && end == out) {
                result.clips.append(entry);
                keptIds.insert(id);
                continue;
            }
            auto piece = sliceClip(clip, {start, end});
            if (keptIds.contains(id)) {
                auto &parts = rightParts[id];
                piece["id"] = timelineId(id, parts.isEmpty() ? revision : revision + ':' + QByteArray::number(parts.size()));
                parts.append(piece);
            } else {
                keptIds.insert(id);
            }
            if (changedAudioBounds)
                cuts[id].pieces.append(piece);
            result.clips.append(piece);
        }
    }

    if (!applyAudioCuts(project, result.clips, cuts)) {
        result.blocked = true;
        return result;
    }
    for (const auto &entry : links) {
        auto link = entry.toMap();
        if (link.contains("clipIds")) {
            QVariantList survivors;
            const auto members = linkMembers(link);
            for (const auto &member : members) {
                const QString id = member.toString();
                if (keptIds.contains(id))
                    survivors.append(member);
                const auto parts = rightParts.value(id);
                for (const auto &part : parts)
                    survivors.append(part.value("id"));
            }
            if (survivors.size() >= 2) {
                link["clipIds"] = survivors;
                result.links.append(link);
            }
            continue;
        }

        const QString audio = link.value("audioClipId").toString();
        const QString video = link.value("videoClipId").toString();
        if (keptIds.contains(audio) && keptIds.contains(video))
            result.links.append(entry);

        const auto audioParts = rightParts.value(audio);
        const auto videoParts = rightParts.value(video);
        qsizetype audioIndex = 0;
        qsizetype videoIndex = 0;
        while (audioIndex < audioParts.size() && videoIndex < videoParts.size()) {
            const auto &sound = audioParts[audioIndex];
            const auto &picture = videoParts[videoIndex];
            const auto soundEnd = sound.value("outUs").toLongLong();
            const auto pictureEnd = picture.value("outUs").toLongLong();
            if (sound.value("inUs").toLongLong() >= pictureEnd) {
                ++videoIndex;
            } else if (picture.value("inUs").toLongLong() >= soundEnd) {
                ++audioIndex;
            } else {
                auto pair = link;
                pair["id"] = timelineId(link.value("id").toString(), revision + ':' + picture.value("id").toByteArray());
                pair["audioClipId"] = sound.value("id");
                pair["videoClipId"] = picture.value("id");
                result.links.append(pair);
                ++audioIndex;
                ++videoIndex;
            }
        }
    }
    return result;
}

}
