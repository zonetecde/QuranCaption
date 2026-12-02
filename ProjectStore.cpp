#include "ProjectStore.h"

#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QRegularExpression>
#include <QSaveFile>
#include <QSet>
#include <QUuid>

#include <algorithm>
#include <iterator>
#include <numeric>
#include <utility>

namespace {

const QString manifestName = QStringLiteral("project.json");
const QString recitation = QStringLiteral("recitation");
const QString captionVideo = QStringLiteral("captionVideo");
const QString notSet = QStringLiteral("notSet");
constexpr qint64 maxJsonInteger = 9007199254740991;
constexpr qint64 minimumClipUs = 1000;

/** Accepts a non-null UUID in its hyphenated representation. */
bool validId(const QString &id)
{
    const QUuid uuid = QUuid::fromString(id);
    return !uuid.isNull() && id.compare(uuid.toString(QUuid::WithoutBraces), Qt::CaseInsensitive) == 0;
}

/** Checks that the workflow is supported by the v1 project library. */
bool validWorkflow(const QString &workflow)
{
    return workflow == recitation || workflow == captionVideo;
}

/** Checks that a project status belongs to the v1 library. */
bool validStatus(const QString &status)
{
    static const QSet<QString> statuses{notSet, "toCaption", "toTranslate", "toReview", "toExport", "exported"};
    return statuses.contains(status);
}

/** Reads an exact nonnegative JSON integer within the v1 range. */
qint64 manifestInteger(const QJsonValue &value)
{
    const qint64 number = value.toInteger(-1);
    return number >= 0 && number <= maxJsonInteger ? number : -1;
}

/** Validates dimensions and the reduced frame-rate fraction. */
bool validCanvas(const QJsonObject &canvas)
{
    const qint64 fpsNum = manifestInteger(canvas.value("fpsNum"));
    const qint64 fpsDen = manifestInteger(canvas.value("fpsDen"));
    return canvas.size() == 4 && manifestInteger(canvas.value("width")) > 0
        && manifestInteger(canvas.value("height")) > 0 && fpsNum > 0 && fpsDen > 0
        && std::gcd(fpsNum, fpsDen) == 1;
}

/** Returns a new UUID in the project manifest's format. */
QString newId()
{
    return QUuid::createUuid().toString(QUuid::WithoutBraces);
}

/** Replaces the committed manifest atomically. */
bool writeManifest(const QString &path, const QJsonObject &manifest)
{
    const QByteArray contents = QJsonDocument(manifest).toJson();
    QSaveFile file(path);
    return file.open(QIODevice::WriteOnly) && file.write(contents) == contents.size() && file.commit();
}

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

/** Checks asset metadata, timeline references, source bounds and explicit A/V pairs. */
bool validTimeline(const QJsonObject &project)
{
    for (const QString &key : {QStringLiteral("assets"), QStringLiteral("tracks"), QStringLiteral("clips")}) {
        if (!project.value(key).isArray())
            return false;
    }
    if (project.contains("avLinks") && !project.value("avLinks").isArray())
        return false;

    QSet<QString> ids{project.value("id").toString().toLower()};
    QHash<QString, QHash<qint64, QJsonObject>> streamsByAsset;
    static const QRegularExpression sha256(QStringLiteral("\\A[0-9a-fA-F]{64}\\z"));
    for (const auto &entry : project.value("assets").toArray()) {
        const auto asset = entry.toObject();
        const QString id = asset.value("id").toString();
        const auto streams = asset.value("streams").toArray();
        if (!registerId(id, ids) || !validAssetPath(asset.value("path").toString())
            || !sha256.match(asset.value("sha256").toString()).hasMatch() || streams.isEmpty())
            return false;
        auto &byIndex = streamsByAsset[id];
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
        if (!registerId(id, ids) || (kind != "audio" && kind != "video"))
            return false;
        trackKinds.insert(id, kind);
    }

    QHash<QString, QJsonObject> clips;
    for (const auto &entry : project.value("clips").toArray()) {
        const auto clip = entry.toObject();
        const QString id = clip.value("id").toString();
        const auto stream = streamsByAsset.value(clip.value("assetId").toString())
                                .value(manifestInteger(clip.value("streamIndex")));
        const qint64 in = manifestInteger(clip.value("inUs"));
        const qint64 out = manifestInteger(clip.value("outUs"));
        const qint64 source = clip.contains("sourceInUs") ? manifestInteger(clip.value("sourceInUs")) : 0;
        if (!registerId(id, ids) || stream.isEmpty()
            || stream.value("kind").toString() != trackKinds.value(clip.value("trackId").toString())
            || in < 0 || out - in < minimumClipUs || source < 0
            || out - in > manifestInteger(stream.value("durationUs")) - source)
            return false;
        clips.insert(id, clip);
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
            if (!clips.contains(id) || linked.contains(id))
                return false;
            linked.insert(id);
        }
    }
    return true;
}

/** Finds the index of the entity with the given ID, or -1. */
qsizetype indexOfId(const QVariantList &entities, const QString &id)
{
    if (id.isEmpty())
        return -1;
    for (qsizetype index = 0; index < entities.size(); ++index) {
        if (entities[index].toMap().value("id").toString() == id)
            return index;
    }
    return -1;
}

/** Finds the named entity, or an empty map. */
QVariantMap byId(const QVariantList &entities, const QString &id)
{
    return entities.value(indexOfId(entities, id)).toMap();
}

/** Lists the members of either an imported A/V pair or a manual group. */
QVariantList linkMembers(const QVariantMap &link)
{
    if (link.contains("clipIds"))
        return link.value("clipIds").toList();
    return {link.value("audioClipId"), link.value("videoClipId")};
}

/** Finds an occurrence's link in the manifest, or -1. */
qsizetype linkIndex(const QVariantList &links, const QString &clipId)
{
    for (qsizetype index = 0; index < links.size(); ++index) {
        if (linkMembers(links[index].toMap()).contains(clipId))
            return index;
    }
    return -1;
}

/** Expands a selection into distinct clip indexes, starting with the gesture's clip. */
QList<qsizetype> editTargets(const QVariantMap &project, const QString &clipId, const QVariantList &selection = {})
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

/** Keeps one independently cut right edge per selected group without breaking a link. */
QList<qsizetype> trimTargets(const QVariantMap &project, const QVariantList &clips,
                            const QString &clipId, bool fromStart, const QVariantList &selection)
{
    if (fromStart)
        return editTargets(project, clipId, selection);

    QList<qsizetype> targets;
    QSet<qsizetype> seen;
    auto representatives = selection;
    representatives.prepend(clipId);
    for (const auto &entry : representatives) {
        const auto group = editTargets(project, entry.toString());
        if (group.isEmpty())
            return {};
        if (seen.contains(group.first()))
            continue;
        const auto edge = clips[group.first()].toMap().value("outUs");
        for (const qsizetype index : group) {
            seen.insert(index);
            if (clips[index].toMap().value("outUs") == edge)
                targets.append(index);
        }
    }
    return targets;
}

/** Removes the requested clips and their link memberships; assets stay in the bin. */
void eraseClips(QVariantMap &project, const QSet<QString> &removed)
{
    if (removed.isEmpty())
        return;
    auto clips = project.value("clips").toList();
    clips.removeIf([&removed](const QVariant &entry) {
        return removed.contains(entry.toMap().value("id").toString());
    });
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
}

/** Returns the duration of the media stream backing this occurrence. */
qint64 sourceDuration(const QVariantMap &project, const QVariantMap &clip)
{
    const auto asset = byId(project.value("assets").toList(), clip.value("assetId").toString());
    const auto streams = asset.value("streams").toList();
    for (const auto &entry : streams) {
        const auto stream = entry.toMap();
        if (stream.value("index") == clip.value("streamIndex"))
            return stream.value("durationUs").toLongLong();
    }
    return 0;
}

/** Returns the common range of legal edge deltas for a clip and its linked companion. */
std::pair<qint64, qint64> trimDeltas(const QVariantMap &project, const QVariantList &clips,
                                    const QList<qsizetype> &targets, bool fromStart)
{
    qint64 lower = -maxJsonInteger;
    qint64 upper = maxJsonInteger;
    for (const qsizetype index : targets) {
        const auto clip = clips[index].toMap();
        const qint64 in = clip.value("inUs").toLongLong();
        const qint64 out = clip.value("outUs").toLongLong();
        const qint64 source = clip.value("sourceInUs").toLongLong();
        const qint64 duration = out - in;
        if (fromStart) {
            lower = std::max(lower, -std::min(in, source));
            upper = std::min(upper, duration - minimumClipUs);
        } else {
            lower = std::max(lower, minimumClipUs - duration);
            const qint64 remaining = sourceDuration(project, clip) - source - duration;
            upper = std::min(upper, std::min(remaining, maxJsonInteger - out));
        }
    }
    return {lower, upper};
}

/** Finds a lane for the occurrence, adding a new lane when its interval is occupied. */
QString availableTrack(QVariantList &tracks, const QVariantList &clips, const QString &kind,
                       qint64 in, qint64 out, const QString &preferred = {}, const QString &editing = {},
                       const QString &newTrackId = {})
{
    QSet<QString> occupied;
    for (const auto &entry : clips) {
        const auto clip = entry.toMap();
        if (clip.value("id").toString() != editing && clip.value("inUs").toLongLong() < out
            && in < clip.value("outUs").toLongLong())
            occupied.insert(clip.value("trackId").toString());
    }
    if (!preferred.isEmpty() && !occupied.contains(preferred))
        return preferred;
    for (const auto &entry : std::as_const(tracks)) {
        const auto track = entry.toMap();
        const QString id = track.value("id").toString();
        if (track.value("kind").toString() == kind && !occupied.contains(id))
            return id;
    }
    const QString id = newTrackId.isEmpty() ? newId() : newTrackId;
    tracks.append(QVariantMap{{"id", id}, {"kind", kind}});
    return id;
}

struct MovePlan {
    QVariantList clips;
    QVariantList links;
};

struct DropPlan {
    MovePlan move;
    QVariantList tracks;
    QVariantList movingIds;
    QString targetTrackId;
};

/** Derives a stable entity ID for the preview and the edit committed on release. */
QString timelineId(const QString &id, const QByteArray &revision)
{
    return QUuid::createUuidV5(QUuid::fromString(id), revision).toString(QUuid::WithoutBraces);
}

using Span = std::pair<qint64, qint64>;
using OverwriteSpans = QHash<QString, QList<Span>>;

/** Removes covered portions while preserving the original offsets of surviving media. */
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
        QList<Span> remaining;
        qint64 cursor = in;
        for (const auto &[start, end] : spans) {
            if (end <= cursor)
                continue;
            if (start >= out)
                break;
            if (start - cursor >= minimumClipUs)
                remaining.append({cursor, start});
            cursor = end;
        }
        if (out - cursor >= minimumClipUs)
            remaining.append({cursor, out});

        for (const auto &[start, end] : remaining) {
            if (start == in && end == out) {
                result.clips.append(entry);
                keptIds.insert(id);
                continue;
            }
            auto piece = clip;
            piece["inUs"] = start;
            piece["outUs"] = end;
            if (start != in)
                piece["sourceInUs"] = clip.value("sourceInUs").toLongLong() + start - in;
            if (keptIds.contains(id)) {
                auto &parts = rightParts[id];
                piece["id"] = timelineId(id, parts.isEmpty() ? revision : revision + ':' + QByteArray::number(parts.size()));
                parts.append(piece);
            } else {
                keptIds.insert(id);
            }
            result.clips.append(piece);
        }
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

/** Computes the final clip and link lists for a standard overwrite move. */
MovePlan planMove(const QVariantMap &project, const QString &clipId, qint64 inUs, const QString &trackId,
                  const QVariantList &selection = {})
{
    const auto tracks = project.value("tracks").toList();
    const auto clips = project.value("clips").toList();
    const auto targets = editTargets(project, clipId, selection);
    if (targets.isEmpty())
        return {};

    const auto selected = clips[targets.first()].toMap();
    const QString currentTrack = selected.value("trackId").toString();
    const auto kind = byId(tracks, currentTrack).value("kind");
    if (!trackId.isEmpty() && byId(tracks, trackId).value("kind") != kind)
        return {};

    qint64 earliest = maxJsonInteger;
    qint64 latest = 0;
    for (const qsizetype i : targets) {
        const auto clip = clips[i].toMap();
        earliest = std::min(earliest, clip.value("inUs").toLongLong());
        latest = std::max(latest, clip.value("outUs").toLongLong());
    }

    const qint64 request = std::clamp(inUs, qint64{0}, maxJsonInteger) - selected.value("inUs").toLongLong();
    const qint64 delta = std::clamp(request, -earliest, maxJsonInteger - latest);
    if (delta == 0 && (trackId.isEmpty() || trackId == currentTrack))
        return {clips, project.value("avLinks").toList()};

    QHash<QString, QVariantMap> moved;
    OverwriteSpans overwritten;
    for (const qsizetype i : targets) {
        auto clip = clips[i].toMap();
        const QString previous = clip.value("trackId").toString();
        const QString destination = previous == currentTrack && !trackId.isEmpty() ? trackId : previous;
        const qint64 in = clip.value("inUs").toLongLong() + delta;
        const qint64 out = clip.value("outUs").toLongLong() + delta;
        clip["inUs"] = in;
        clip["outUs"] = out;
        clip["trackId"] = destination;
        moved.insert(clip.value("id").toString(), clip);
        if (delta != 0 || destination != previous)
            overwritten[destination].append({in, out});
    }

    return overwriteClips(project, moved, overwritten);
}

/** Plans a bin insertion, optionally overwriting the destination of its matching stream. */
DropPlan planBinDrop(const QVariantMap &project, const QString &assetId, qint64 atUs, const QString &destination)
{
    const auto asset = byId(project.value("assets").toList(), assetId);
    if (asset.isEmpty() || atUs < 0 || atUs > maxJsonInteger)
        return {};

    DropPlan result;
    result.tracks = project.value("tracks").toList();
    result.targetTrackId = destination;
    const QString targetKind = byId(result.tracks, destination).value("kind").toString();
    if (!destination.isEmpty() && targetKind.isEmpty())
        return {};

    const auto clips = project.value("clips").toList();
    const auto streams = asset.value("streams").toList();
    const QByteArray revision = project.value("revision").toByteArray();
    QHash<QString, QString> inserted;
    QVariantList insertedClips;
    OverwriteSpans overwritten;
    for (const QString &kind : {QStringLiteral("video"), QStringLiteral("audio")}) {
        for (const auto &entry : streams) {
            const auto stream = entry.toMap();
            if (stream.value("kind").toString() != kind)
                continue;
            const qint64 start = atUs + stream.value("startUs").toLongLong();
            const qint64 end = start + stream.value("durationUs").toLongLong();
            if (start < atUs || end > maxJsonInteger)
                return {};
            const QByteArray suffix = kind.toLatin1() + ':' + revision;
            const QString id = timelineId(assetId, "drop-clip:" + suffix);
            const QString track = kind == targetKind ? destination
                : availableTrack(result.tracks, clips, kind, start, end, {}, {},
                                 timelineId(assetId, "drop-auto-track:" + suffix));
            if (kind == targetKind)
                overwritten[destination].append({start, end});
            if (result.targetTrackId.isEmpty())
                result.targetTrackId = track;
            insertedClips.append(QVariantMap{{"id", id}, {"trackId", track}, {"assetId", assetId},
                                             {"streamIndex", stream.value("index")},
                                             {"inUs", start}, {"outUs", end}, {"sourceInUs", 0}});
            inserted.insert(kind, id);
            result.movingIds.append(id);
            break;
        }
    }

    if (!targetKind.isEmpty() && !inserted.contains(targetKind))
        return {};
    result.move = overwritten.isEmpty()
        ? MovePlan{clips, project.value("avLinks").toList()} : overwriteClips(project, {}, overwritten);
    result.move.clips.append(insertedClips);
    if (inserted.size() == 2) {
        result.move.links.append(QVariantMap{{"id", timelineId(assetId, "drop-link:" + revision)},
                                            {"audioClipId", inserted.value("audio")},
                                            {"videoClipId", inserted.value("video")}});
    }
    return result;
}

/** Plans the target lane and one atomic timeline edit for a drop gesture. */
DropPlan planDrop(QVariantMap project, const QString &sourceId, bool fromBin, qint64 atUs,
                  const QString &trackId, const QString &newTrack, const QVariantList &selection)
{
    QString destination = trackId;
    auto tracks = project.value("tracks").toList();
    if (!newTrack.isEmpty()) {
        const bool video = newTrack == "videoAbove";
        if (!trackId.isEmpty() || (!video && newTrack != "audioAbove" && newTrack != "audioBelow"))
            return {};
        const QByteArray seed = "drop-track:" + newTrack.toLatin1() + ':' + project.value("revision").toByteArray();
        destination = timelineId(sourceId, seed);
        const QVariantMap track{{"id", destination}, {"kind", video ? "video" : "audio"}};
        auto position = tracks.size();
        if (newTrack == "audioAbove") {
            auto firstAudio = std::find_if(tracks.cbegin(), tracks.cend(), [](const QVariant &entry) {
                return entry.toMap().value("kind").toString() == "audio";
            });
            position = std::distance(tracks.cbegin(), firstAudio);
        }
        tracks.insert(position, track);
        project["tracks"] = tracks;
    }

    if (fromBin)
        return planBinDrop(project, sourceId, atUs, destination);
    if (destination.isEmpty())
        return {};
    auto move = planMove(project, sourceId, atUs, destination, selection);
    if (move.clips.isEmpty())
        return {};
    QVariantList movingIds;
    const auto clips = project.value("clips").toList();
    for (const qsizetype index : editTargets(project, sourceId, selection))
        movingIds.append(clips[index].toMap().value("id"));
    return {std::move(move), tracks, movingIds, destination};
}


/** Assigns unique display names in the manifest's track order. */
QVariantMap timelineTrackNames(const QVariantList &tracks)
{
    QVariantMap names;
    QSet<QString> used;
    for (const auto &entry : tracks) {
        const auto track = entry.toMap();
        const QString custom = track.value("name").toString().trimmed();
        if (!custom.isEmpty()) {
            names.insert(track.value("id").toString(), custom);
            used.insert(custom.toCaseFolded());
        }
    }

    int videoNumber = 0;
    int audioNumber = 0;
    for (const auto &entry : tracks) {
        const auto track = entry.toMap();
        const QString id = track.value("id").toString();
        const bool video = track.value("kind").toString() == "video";
        int &number = video ? videoNumber : audioNumber;
        ++number;
        if (names.contains(id))
            continue;
        QString pattern = video ? qtTrId("editor.timeline.videoNumbered") : qtTrId("editor.timeline.audioNumbered");
        if (!pattern.contains("%1"))
            pattern += " %1";
        QString name = pattern.arg(number);
        while (used.contains(name.toCaseFolded()))
            name = pattern.arg(++number);
        names.insert(id, name);
        used.insert(name.toCaseFolded());
    }
    return names;
}


}

ProjectStore::ProjectStore(const QString &projectsDirectory, QObject *parent)
    : QObject(parent), m_directory(projectsDirectory)
{
    for (const QString &id : m_directory.entryList(QDir::Dirs | QDir::NoDotAndDotDot | QDir::NoSymLinks)) {
        if (!validId(id) || !m_directory.exists(id + '/' + manifestName))
            continue;
        QString error;
        const QVariantMap project = readProject(id, error);
        if (!project.isEmpty())
            m_projects.append(project);
        else if (m_errorMessage.isEmpty())
            m_errorMessage = error;
    }
}

bool ProjectStore::createProject(const QString &title, const QString &workflow,
                                 const QString &orientation, const QString &status)
{
    const QString name = title.trimmed();
    if (name.isEmpty())
        return fail(qtTrId("project.error.titleRequired"));
    if (!validWorkflow(workflow) || !validStatus(status)
        || (orientation != "portrait" && orientation != "landscape" && orientation != "square"))
        return fail(qtTrId("project.error.invalidOptions"));

    const QString id = newId();
    const QJsonObject canvas{{"width", orientation == "landscape" ? 1920 : 1080},
                             {"height", orientation == "portrait" ? 1920 : 1080}, {"fpsNum", 30}, {"fpsDen", 1}};
    const QJsonObject manifest{
        {"schemaVersion", 1}, {"id", id}, {"revision", 0}, {"title", name}, {"initialWorkflow", workflow},
        {"projectStatus", status}, {"canvas", canvas},
        {"assets", QJsonArray{}}, {"tracks", QJsonArray{}}, {"clips", QJsonArray{}},
    };

    if (!m_directory.mkpath(QStringLiteral(".")) || !m_directory.mkdir(id))
        return fail(qtTrId("project.error.createFolder"));
    if (!writeManifest(m_directory.filePath(id + '/' + manifestName), manifest)) {
        m_directory.rmdir(id);
        return fail(qtTrId("project.error.save"));
    }

    m_currentProject = manifest.toVariantMap();
    m_projects.prepend(m_currentProject);
    setErrorMessage({});
    emit projectsChanged();
    emit currentProjectChanged();
    emit historyChanged();
    return true;
}

bool ProjectStore::openProject(const QString &id)
{
    QString error;
    const QVariantMap project = readProject(id, error);
    if (project.isEmpty())
        return fail(error);

    setErrorMessage({});
    if (m_currentProject != project) {
        const qsizetype index = indexOfId(m_projects, id);
        if (index >= 0 && m_projects[index].toMap() != project) {
            m_history.remove(id);
            m_projects[index] = project;
            emit projectsChanged();
        }
        m_currentProject = project;
        emit currentProjectChanged();
        emit historyChanged();
    }
    return true;
}

void ProjectStore::closeProject()
{
    setErrorMessage({});
    if (m_currentProject.isEmpty())
        return;
    m_currentProject.clear();
    emit currentProjectChanged();
    emit historyChanged();
}

QUrl ProjectStore::assetUrl(const QString &assetId) const
{
    const auto asset = byId(m_currentProject.value("assets").toList(), assetId);
    if (asset.isEmpty())
        return {};
    const QString id = m_currentProject.value("id").toString();
    const QDir folder(m_directory.filePath(id));
    const QString root = folder.canonicalPath();
    const QFileInfo file(folder.filePath(asset.value("path").toString()));
    const QString path = file.canonicalFilePath();
    if (root.isEmpty() || !file.isFile() || !path.startsWith(root + "/assets/"))
        return {};
    return QUrl::fromLocalFile(path);
}

bool ProjectStore::insertAsset(const QString &assetId, qint64 atUs)
{
    return dropOnTimeline(assetId, true, atUs, {}, {});
}

QVariantMap ProjectStore::previewDrop(const QString &sourceId, bool fromBin, qint64 atUs,
                                      const QString &trackId, const QString &newTrack, const QVariantList &selection) const
{
    const auto result = planDrop(m_currentProject, sourceId, fromBin, atUs, trackId, newTrack, selection);
    if (result.move.clips.isEmpty())
        return {};
    return {{"clips", result.move.clips}, {"tracks", result.tracks},
            {"trackNames", timelineTrackNames(result.tracks)}, {"targetTrackId", result.targetTrackId},
            {"movingIds", result.movingIds}};
}

bool ProjectStore::dropOnTimeline(const QString &sourceId, bool fromBin, qint64 atUs,
                                  const QString &trackId, const QString &newTrack, const QVariantList &selection)
{
    auto result = planDrop(m_currentProject, sourceId, fromBin, atUs, trackId, newTrack, selection);
    if (result.move.clips.isEmpty())
        return fail(qtTrId("editor.timeline.error"));

    auto project = m_currentProject;
    if (result.tracks != project.value("tracks").toList())
        project["tracks"] = std::move(result.tracks);
    if (result.move.clips != project.value("clips").toList()) {
        project["clips"] = std::move(result.move.clips);
        project["avLinks"] = std::move(result.move.links);
    }
    return commitEdit(project);
}


QVariantList ProjectStore::previewMove(const QString &clipId, qint64 inUs, const QString &trackId) const
{
    return planMove(m_currentProject, clipId, inUs, trackId).clips;
}

bool ProjectStore::moveClip(const QString &clipId, qint64 inUs, const QString &trackId)
{
    auto plan = planMove(m_currentProject, clipId, inUs, trackId);
    if (plan.clips.isEmpty())
        return fail(qtTrId("editor.timeline.error"));

    auto project = m_currentProject;
    if (plan.clips != project.value("clips").toList()) {
        project["clips"] = std::move(plan.clips);
        project["avLinks"] = std::move(plan.links);
    }
    return commitEdit(project);
}

bool ProjectStore::addTrack(const QString &kind)
{
    if (m_currentProject.isEmpty() || (kind != "video" && kind != "audio"))
        return fail(qtTrId("editor.timeline.error"));
    auto project = m_currentProject;
    auto tracks = project.value("tracks").toList();
    tracks.append(QVariantMap{{"id", newId()}, {"kind", kind}});
    project["tracks"] = std::move(tracks);
    return commitEdit(project);
}

bool ProjectStore::moveTrack(const QString &trackId, int direction)
{
    auto project = m_currentProject;
    auto tracks = project.value("tracks").toList();
    const qsizetype index = indexOfId(tracks, trackId);
    if (index < 0 || (direction != -1 && direction != 1))
        return fail(qtTrId("editor.timeline.error"));

    const QString kind = tracks[index].toMap().value("kind").toString();
    // Higher video layers draw later, while audio tracks are displayed in manifest order.
    const qsizetype step = kind == "video" ? -direction : direction;
    for (qsizetype next = index + step; next >= 0 && next < tracks.size(); next += step) {
        if (tracks[next].toMap().value("kind").toString() != kind)
            continue;
        tracks.swapItemsAt(index, next);
        project["tracks"] = std::move(tracks);
        return commitEdit(project);
    }
    return false;
}

bool ProjectStore::removeTrack(const QString &trackId)
{
    auto project = m_currentProject;
    auto tracks = project.value("tracks").toList();
    const qsizetype index = indexOfId(tracks, trackId);
    if (index < 0)
        return fail(qtTrId("editor.timeline.error"));

    const auto clips = project.value("clips").toList();
    QSet<QString> removed;
    for (const auto &entry : clips) {
        const auto clip = entry.toMap();
        if (clip.value("trackId").toString() == trackId)
            removed.insert(clip.value("id").toString());
    }
    eraseClips(project, removed);
    tracks.removeAt(index);
    project["tracks"] = std::move(tracks);
    return commitEdit(project);
}

bool ProjectStore::renameTrack(const QString &trackId, const QString &name)
{
    auto project = m_currentProject;
    auto tracks = project.value("tracks").toList();
    const qsizetype index = indexOfId(tracks, trackId);
    const QString trimmed = name.trimmed();
    if (index < 0 || trimmed.isEmpty())
        return fail(qtTrId("editor.timeline.error"));

    const auto names = timelineTrackNames(tracks);
    for (auto it = names.cbegin(); it != names.cend(); ++it) {
        if (it.key() != trackId && it.value().toString().compare(trimmed, Qt::CaseInsensitive) == 0)
            return fail(qtTrId("editor.timeline.error"));
    }
    if (names.value(trackId) == trimmed)
        return commitEdit(project);

    auto track = tracks[index].toMap();
    track["name"] = trimmed;
    tracks[index] = track;
    project["tracks"] = std::move(tracks);
    return commitEdit(project);
}

QString ProjectStore::trackName(const QString &trackId) const
{
    return timelineTrackNames(m_currentProject.value("tracks").toList()).value(trackId).toString();
}


QVariantMap ProjectStore::trimBounds(const QString &clipId, bool fromStart, const QVariantList &selection) const
{
    const auto clips = m_currentProject.value("clips").toList();
    const auto targets = trimTargets(m_currentProject, clips, clipId, fromStart, selection);
    if (targets.isEmpty())
        return {};

    const auto [lower, upper] = trimDeltas(m_currentProject, clips, targets, fromStart);
    const qint64 edge = clips[targets.first()].toMap().value(fromStart ? "inUs" : "outUs").toLongLong();
    QVariantList clipIds;
    for (const qsizetype index : targets)
        clipIds.append(clips[index].toMap().value("id"));
    return {{"minUs", edge + lower}, {"maxUs", edge + upper}, {"clipIds", clipIds}};
}

bool ProjectStore::trimClip(const QString &clipId, bool fromStart, qint64 timeUs, const QVariantList &selection)
{
    auto project = m_currentProject;
    auto tracks = project.value("tracks").toList();
    auto clips = project.value("clips").toList();
    const auto targets = trimTargets(project, clips, clipId, fromStart, selection);
    if (targets.isEmpty())
        return fail(qtTrId("editor.timeline.error"));

    const QString edge = fromStart ? "inUs" : "outUs";
    const qint64 oldTime = clips[targets.first()].toMap().value(edge).toLongLong();
    const auto [lower, upper] = trimDeltas(project, clips, targets, fromStart);
    const qint64 requested = std::clamp(timeUs, qint64{0}, maxJsonInteger) - oldTime;
    const qint64 delta = std::clamp(requested, lower, upper);
    if (delta == 0)
        return commitEdit(project);
    for (const qsizetype index : targets) {
        auto clip = clips[index].toMap();
        clip[edge] = clip.value(edge).toLongLong() + delta;
        if (fromStart)
            clip["sourceInUs"] = clip.value("sourceInUs").toLongLong() + delta;
        if (fromStart ? delta < 0 : delta > 0) {
            const QString current = clip.value("trackId").toString();
            const QString kind = byId(tracks, current).value("kind").toString();
            clip["trackId"] = availableTrack(tracks, clips, kind, clip.value("inUs").toLongLong(),
                                             clip.value("outUs").toLongLong(), current, clip.value("id").toString());
        }
        clips[index] = clip;
    }
    project["tracks"] = tracks;
    project["clips"] = clips;
    return commitEdit(project);
}

bool ProjectStore::removeClip(const QString &clipId)
{
    return removeClips({clipId});
}

bool ProjectStore::removeClips(const QVariantList &selection)
{
    auto project = m_currentProject;
    const auto targets = editTargets(project, selection.value(0).toString(), selection);
    if (targets.isEmpty())
        return fail(qtTrId("editor.timeline.error"));

    const auto clips = project.value("clips").toList();
    QSet<QString> removed;
    for (const qsizetype index : targets)
        removed.insert(clips[index].toMap().value("id").toString());
    eraseClips(project, removed);
    return commitEdit(project);
}

QString ProjectStore::clipLinkAction(const QVariantList &selection) const
{
    const QString first = selection.value(0).toString();
    const auto targets = editTargets(m_currentProject, first, selection);
    if (targets.size() < 2)
        return {};
    const auto links = m_currentProject.value("avLinks").toList();
    const qsizetype link = linkIndex(links, first);
    return link >= 0 && linkMembers(links[link].toMap()).size() == targets.size() ? "unlink" : "link";
}

bool ProjectStore::toggleClipLink(const QVariantList &selection)
{
    const QString action = clipLinkAction(selection);
    const QString first = selection.value(0).toString();
    if (action == "unlink")
        return unlinkClip(first);
    if (action.isEmpty())
        return false;

    auto project = m_currentProject;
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
    return commitEdit(project);
}

bool ProjectStore::unlinkClip(const QString &clipId)
{
    auto project = m_currentProject;
    auto links = project.value("avLinks").toList();
    const qsizetype index = linkIndex(links, clipId);
    if (index < 0)
        return fail(qtTrId("editor.timeline.error"));
    links.removeAt(index);
    project["avLinks"] = links;
    return commitEdit(project);
}

bool ProjectStore::canUndo() const
{
    const auto history = m_history.constFind(m_currentProject.value("id").toString());
    return history != m_history.constEnd() && !history->undo.isEmpty();
}

bool ProjectStore::canRedo() const
{
    const auto history = m_history.constFind(m_currentProject.value("id").toString());
    return history != m_history.constEnd() && !history->redo.isEmpty();
}

bool ProjectStore::undo()
{
    return restoreHistory(false);
}

bool ProjectStore::redo()
{
    return restoreHistory(true);
}

bool ProjectStore::saveRevision(QVariantMap &project)
{
    const qint64 revision = m_currentProject.value("revision").toLongLong();
    if (revision == maxJsonInteger)
        return fail(qtTrId("project.error.save"));
    project["revision"] = revision + 1;
    const auto manifest = QJsonObject::fromVariantMap(project);
    if (!validTimeline(manifest))
        return fail(qtTrId("project.error.invalidManifest"));
    const QString id = project.value("id").toString();
    if (!writeManifest(m_directory.filePath(id + '/' + manifestName), manifest))
        return fail(qtTrId("project.error.save"));
    return true;
}

bool ProjectStore::commitEdit(QVariantMap project)
{
    const QString id = m_currentProject.value("id").toString();
    if (id.isEmpty() || project.value("id").toString() != id)
        return fail(qtTrId("editor.timeline.error"));
    if (project == m_currentProject) {
        setErrorMessage({});
        return true;
    }
    if (!saveRevision(project))
        return false;
    auto &history = m_history[id];
    history.undo.append(m_currentProject);
    history.redo.clear();
    publishEdit(project);
    return true;
}

bool ProjectStore::restoreHistory(bool forward)
{
    if (!(forward ? canRedo() : canUndo()))
        return false;
    auto &history = m_history[m_currentProject.value("id").toString()];
    auto &from = forward ? history.redo : history.undo;
    auto &to = forward ? history.undo : history.redo;
    auto project = from.constLast();
    if (!saveRevision(project))
        return false;
    from.removeLast();
    to.append(m_currentProject);
    publishEdit(project);
    return true;
}

void ProjectStore::publishEdit(const QVariantMap &project)
{
    const qsizetype index = indexOfId(m_projects, project.value("id").toString());
    if (index < 0)
        m_projects.prepend(project);
    else
        m_projects[index] = project;
    m_currentProject = project;
    setErrorMessage({});
    emit projectsChanged();
    emit currentProjectChanged();
    emit historyChanged();
}

QVariantMap ProjectStore::readProject(const QString &id, QString &error) const
{
    if (!validId(id)) {
        error = qtTrId("project.error.invalidId");
        return {};
    }

    const QFileInfo folder(m_directory.filePath(id));
    const QFileInfo manifestFile(folder.filePath() + '/' + manifestName);
    QFile file(manifestFile.filePath());
    if (!folder.isDir() || folder.isSymLink() || folder.isJunction() || !manifestFile.isFile()
        || manifestFile.isSymLink() || !file.open(QIODevice::ReadOnly)) {
        error = qtTrId("project.error.read");
        return {};
    }
    const QByteArray contents = file.readAll();
    if (file.error() != QFileDevice::NoError) {
        error = qtTrId("project.error.read");
        return {};
    }
    const QJsonDocument document = QJsonDocument::fromJson(contents);
    QJsonObject manifest = document.object();
    if (!document.isObject() || manifestInteger(manifest.value("schemaVersion")) < 1) {
        error = qtTrId("project.error.invalidManifest");
        return {};
    }
    if (manifest.value("schemaVersion").toInteger() != 1) {
        error = qtTrId("project.error.unsupportedVersion");
        return {};
    }

    // Drop the retired creation field from the in-memory manifest of earlier v1 projects.
    manifest.remove("presetId");
    static const QSet<QString> supportedKeys{"schemaVersion", "id", "revision", "title", "initialWorkflow",
                                             "projectStatus", "canvas", "assets", "tracks", "clips", "avLinks"};
    for (auto entry = manifest.constBegin(); entry != manifest.constEnd(); ++entry) {
        if (!supportedKeys.contains(entry.key())) {
            error = qtTrId("project.error.unsupportedFeatures");
            return {};
        }
    }

    const QJsonValue workflow = manifest.value("initialWorkflow");
    const QString workflowId = workflow.isUndefined() ? recitation : workflow.toString();
    const QJsonValue status = manifest.value("projectStatus");
    const QString statusId = status.isUndefined() ? notSet : status.toString();
    if (manifest.value("id").toString() != id || manifestInteger(manifest.value("revision")) < 0
        || manifest.value("title").toString().trimmed().isEmpty() || !validWorkflow(workflowId)
        || !validStatus(statusId) || !validCanvas(manifest.value("canvas").toObject())) {
        error = qtTrId("project.error.invalidManifest");
        return {};
    }

    if (!validTimeline(manifest)) {
        error = qtTrId("project.error.invalidManifest");
        return {};
    }

    manifest["initialWorkflow"] = workflowId;
    manifest["projectStatus"] = statusId;
    return manifest.toVariantMap();
}

bool ProjectStore::fail(const QString &message)
{
    setErrorMessage(message);
    return false;
}

void ProjectStore::setErrorMessage(const QString &message)
{
    if (m_errorMessage == message)
        return;
    m_errorMessage = message;
    emit errorMessageChanged();
}
