#include "CompositionPlanner.h"
#include "CompositionTracks.h"

CompositionPlanner::ActiveMedia CompositionPlanner::at(const QVariantMap &project, qint64 positionUs)
{
    const CompositionTracks layout(project.value("tracks").toList());
    ActiveMedia active;
    auto &[video, audio, pairedVideo, topVideoId] = active;
    qsizetype top = -1;
    const auto clips = project.value("clips").toList();
    for (const QVariant &entry : clips) {
        const QVariantMap clip = entry.toMap();
        if (!layout.enabled(clip.value("trackId").toString()) || !clip.contains("assetId")
            || positionUs < clip.value("inUs").toLongLong()
            || positionUs >= clip.value("outUs").toLongLong())
            continue;
        const QString id = clip.value("id").toString();
        const qsizetype order = layout.videoOrder(clip.value("trackId").toString());
        if (order < 0) {
            audio.insert(id, clip);
        } else {
            video.insert(id, clip);
            if (CompositionTracks::covers(order, top)) {
                topVideoId = id;
                top = order;
            }
        }
    }

    // Keep an aligned pair on one decoder clock even when another video covers it.
    const QVariantList links = project.value("avLinks").toList();
    for (const QVariant &entry : links) {
        const QVariantMap link = entry.toMap();
        const QString videoId = link.value("videoClipId").toString();
        const QString audioId = link.value("audioClipId").toString();
        const auto picture = video.constFind(videoId);
        const auto sound = audio.constFind(audioId);
        if (picture != video.cend() && sound != audio.cend() && picture->value("inUs") == sound->value("inUs")
            && picture->value("sourceInUs").toLongLong() == sound->value("sourceInUs").toLongLong()) {
            pairedVideo.insert(videoId);
            audio.remove(audioId);
        }
    }
    return active;
}
