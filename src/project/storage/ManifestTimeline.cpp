#include "ManifestTimeline.h"
#include "project/storage/ManifestV1.h"
#include "project/storage/SubtitlePayload.h"

namespace ProjectData {

/** Adds an entity UUID only if no other entity in this manifest uses it. */
bool registerId(const QString &id, QSet<QString> &ids)
{
    const QString normalized = id.toLower();
    if (!validId(id) || ids.contains(normalized))
        return false;
    ids.insert(normalized);
    return true;
}

/** Accepts paths relative to the project's managed assets directory. */
bool validAssetPath(const QString &path)
{
    return path.startsWith("assets/") && path.size() > 7 && QDir::cleanPath(path) == path
        && !path.contains(':') && !path.contains('\\') && !path.contains(QChar::Null);
}

bool validTimeline(const QJsonObject &project)
{
    for (const QString &key : {QStringLiteral("assets"), QStringLiteral("tracks"), QStringLiteral("clips")}) {
        if (!project.value(key).isArray())
            return false;
    }
    if (project.contains("avLinks") && !project.value("avLinks").isArray())
        return false;

    QSet<QString> ids{project.value("id").toString().toLower()}, stillImages;
    QHash<QString, QHash<qint64, QJsonObject>> streamsByAsset;
    static const QRegularExpression sha256(QStringLiteral("\\A[0-9a-fA-F]{64}\\z"));
    for (const auto &entry : project.value("assets").toArray()) {
        const auto asset = entry.toObject();
        const QString id = asset.value("id").toString();
        const auto streams = asset.value("streams").toArray();
        if (!registerId(id, ids) || !validAssetPath(asset.value("path").toString())
            || !sha256.match(asset.value("sha256").toString()).hasMatch() || streams.isEmpty()
            || (asset.contains("stillImage") && !asset.value("stillImage").isBool()))
            return false;
        auto &byIndex = streamsByAsset[id];
        if (asset.value("stillImage").toBool()) {
            if (streams.size() != 1 || streams.first().toObject().value("kind") != "video") return false;
            stillImages.insert(id);
        }
        for (const auto &value : streams) {
            const auto stream = value.toObject();
            const qint64 index = manifestInteger(stream.value("index"));
            const QString kind = stream.value("kind").toString();
            if (index < 0 || byIndex.contains(index) || (kind != "audio" && kind != "video")
                || manifestInteger(stream.value("durationUs")) < minimumClipUs
                || (stream.contains("startUs") && manifestInteger(stream.value("startUs")) < 0))
                return false;
            byIndex.insert(index, stream);
        }
    }

    QHash<QString, QString> trackKinds;
    for (const auto &entry : project.value("tracks").toArray()) {
        const auto track = entry.toObject();
        const QString id = track.value("id").toString();
        const QString kind = track.value("kind").toString();
        if (!registerId(id, ids) || (kind != "audio" && kind != "video" && kind != "subtitle")
            || (track.contains("outputEnabled") && !track.value("outputEnabled").isBool())
            || (track.contains("locked") && !track.value("locked").isBool()))
            return false;
        trackKinds.insert(id, kind);
    }

    const bool isRecitation = project.value("initialWorkflow") == recitation;
    const QString quranTrack = project.value("quranTrackId").toString();
    if (isRecitation ? trackKinds.value(quranTrack) != "subtitle" : project.contains("quranTrackId"))
        return false;

    QHash<QString, QList<Span>> subtitleSpans;
    QHash<QString, QJsonObject> clips;
    for (const auto &entry : project.value("clips").toArray()) {
        const auto clip = entry.toObject();
        const QString id = clip.value("id").toString();
        const QString track = clip.value("trackId").toString();
        const QString kind = trackKinds.value(track);
        const qint64 in = manifestInteger(clip.value("inUs"));
        const qint64 out = manifestInteger(clip.value("outUs"));
        if (!registerId(id, ids) || in < 0 || out <= in)
            return false;
        if (kind == "subtitle") {
            if (!validSubtitle(clip) || (isRecitation && !fitsRecitationTrack(clip.value("content").toObject(), track == quranTrack)))
                return false;
            subtitleSpans[track].append({in, out});
        } else {
            const auto stream = streamsByAsset.value(clip.value("assetId").toString())
                                    .value(manifestInteger(clip.value("streamIndex")));
            const qint64 source = clip.contains("sourceInUs") ? manifestInteger(clip.value("sourceInUs")) : 0;
            if (clip.contains("audioClipId") || stream.isEmpty() || stream.value("kind").toString() != kind
                || out - in < minimumClipUs || source < 0
                || (!stillImages.contains(clip.value("assetId").toString())
                    && out - in > manifestInteger(stream.value("durationUs")) - source))
                return false;
        }
        clips.insert(id, clip);
    }
    if (!validSubtitleSpacing(std::move(subtitleSpans)))
        return false;
    for (const auto &clip : clips) {
        if (clip.contains("audioClipId")
            && trackKinds.value(clips.value(clip.value("audioClipId").toString()).value("trackId").toString()) != "audio")
            return false;
    }

    QSet<QString> linked;
    for (const auto &entry : project.value("avLinks").toArray()) {
        const auto link = entry.toObject();
        const QString audio = link.value("audioClipId").toString();
        const QString video = link.value("videoClipId").toString();
        if (!registerId(link.value("id").toString(), ids))
            return false;
        auto members = link.value("clipIds").toArray();
        if (link.contains("clipIds")) {
            if (members.size() < 2 || link.contains("audioClipId") || link.contains("videoClipId"))
                return false;
        } else {
            if (trackKinds.value(clips.value(audio).value("trackId").toString()) != "audio"
                || trackKinds.value(clips.value(video).value("trackId").toString()) != "video"
                || clips.value(audio).value("assetId") != clips.value(video).value("assetId"))
                return false;
            members = {audio, video};
        }
        for (const auto &member : members) {
            const QString id = member.toString();
            if (!clips.value(id).contains("assetId") || linked.contains(id))
                return false;
            linked.insert(id);
        }
    }
    const auto markers = project.value("markers");
    if (!markers.isUndefined() && !markers.isArray())
        return false;
    for (const auto &entry : markers.toArray()) {
        const auto marker = entry.toObject();
        if (!registerId(marker.value("id").toString(), ids)
            || manifestInteger(marker.value("timeUs")) < 0 || !marker.value("name").isString())
            return false;
    }
    return true;
}

}
