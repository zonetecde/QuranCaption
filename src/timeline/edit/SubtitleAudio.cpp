#include "timeline/edit/SubtitleAudio.h"
#include "project/document/TimelineQueries.h"
#include "timeline/edit/ClipSlice.h"

#include <QSet>

#include <utility>

namespace ProjectData {

void bindNewSubtitles(QVariantList &subtitles, const QVariantList &clips, const QVariantList &tracks, bool enabledOnly)
{
    QHash<QString, qsizetype> audioTracks;
    for (qsizetype i = 0; i < tracks.size(); ++i) {
        const auto track = tracks[i].toMap();
        if (track.value("kind") == "audio" && (!enabledOnly || track.value("outputEnabled", true).toBool()))
            audioTracks.insert(track.value("id").toString(), i);
    }
    struct Candidate { QString id; ClipInterval interval; qsizetype track; };
    QList<Candidate> candidates;
    for (const auto &entry : clips) {
        const auto clip = entry.toMap();
        const auto track = audioTracks.constFind(clip.value("trackId").toString());
        if (track != audioTracks.cend())
            candidates.append({clip.value("id").toString(), ClipInterval::fromClip(clip), *track});
    }
    for (auto &entry : subtitles) {
        auto subtitle = entry.toMap();
        const auto interval = ClipInterval::fromClip(subtitle);
        const Candidate *best = nullptr;
        qint64 bestOverlap = 0;
        for (const auto &audio : candidates) {
            const auto overlap = qMin(interval.out, audio.interval.out) - qMax(interval.in, audio.interval.in);
            if (overlap > bestOverlap || (best && overlap == bestOverlap && audio.track < best->track)) {
                best = &audio;
                bestOverlap = overlap;
            }
        }
        if (best) {
            subtitle["audioClipId"] = best->id;
            entry = std::move(subtitle);
        }
    }
}

bool applyAudioCuts(const QVariantMap &project, QVariantList &clips, const AudioCuts &cuts)
{
    if (cuts.isEmpty())
        return true;
    const auto tracks = project.value("tracks").toList();
    QVariantList result;
    result.reserve(clips.size());
    for (const auto &entry : std::as_const(clips)) {
        const auto subtitle = entry.toMap();
        const auto cut = cuts.constFind(subtitle.value("audioClipId").toString());
        if (cut == cuts.cend()) {
            result.append(entry);
            continue;
        }
        const auto original = ClipInterval::fromClip(subtitle);
        QVariantList pieces;
        for (const auto &audio : cut->pieces) {
            const auto kept = ClipInterval::fromClip(audio);
            const ClipInterval interval{
                kept.in > cut->original.in ? qMax(original.in, kept.in) : original.in,
                kept.out < cut->original.out ? qMin(original.out, kept.out) : original.out
            };
            if (interval.in >= interval.out)
                continue;
            auto piece = sliceClip(subtitle, interval);
            piece["audioClipId"] = audio.value("id");
            if (!pieces.isEmpty())
                piece["id"] = timelineId(subtitle.value("id").toString(), "audio-cut:" + audio.value("id").toByteArray());
            pieces.append(piece);
        }
        if ((pieces.size() != 1 || pieces.first() != entry) && isLocked(tracks, subtitle.value("trackId").toString()))
            return false;
        result.append(pieces);
    }
    clips = std::move(result);
    return true;
}

QString boundAudioId(const QVariantMap &project, const QString &clipId)
{
    if (clipId.isEmpty())
        return {};
    const auto clips = project.value("clips").toList();
    const auto clip = byId(clips, clipId);
    const auto owner = clip.value("audioClipId").toString();
    if (!owner.isEmpty())
        return owner;
    for (const auto &entry : clips)
        if (entry.toMap().value("audioClipId") == clipId)
            return clipId;
    return {};
}

bool canUnbindSubtitles(const QVariantMap &project, const QString &clipId)
{
    const auto audioId = boundAudioId(project, clipId);
    if (audioId.isEmpty())
        return false;
    const auto tracks = project.value("tracks").toList();
    for (const auto &entry : project.value("clips").toList()) {
        const auto clip = entry.toMap();
        if (clip.value("audioClipId") == audioId && isLocked(tracks, clip.value("trackId").toString()))
            return false;
    }
    return true;
}

QString subtitleBindingTarget(const QVariantMap &project, const QVariantList &selection)
{
    const auto clips = project.value("clips").toList();
    const auto tracks = project.value("tracks").toList();
    QString audioId;
    QSet<QString> owners;
    bool hasUnboundSubtitle = false;
    for (const auto &id : selection) {
        const auto clip = byId(clips, id.toString());
        const auto track = byId(tracks, clip.value("trackId").toString());
        if (track.value("locked").toBool())
            return {};
        const auto kind = track.value("kind").toString();
        if (kind == "audio" && (audioId.isEmpty() || audioId == id.toString())) {
            audioId = id.toString();
        } else if (kind == "subtitle") {
            const auto owner = clip.value("audioClipId").toString();
            if (owner.isEmpty())
                hasUnboundSubtitle = true;
            else
                owners.insert(owner);
        } else {
            return {};
        }
    }
    owners.remove(audioId);
    return hasUnboundSubtitle && owners.isEmpty() ? audioId : QString{};
}

}
