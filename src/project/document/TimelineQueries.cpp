#include "TimelineQueries.h"

namespace ProjectData {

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

QVariantMap byId(const QVariantList &entities, const QString &id)
{
    return entities.value(indexOfId(entities, id)).toMap();
}

bool isLocked(const QVariantList &tracks, const QString &id)
{
    return byId(tracks, id).value("locked").toBool();
}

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

bool isStillImage(const QVariantMap &project, const QString &assetId)
{
    return byId(project.value("assets").toList(), assetId).value("stillImage").toBool();
}

QString newId()
{
    return QUuid::createUuid().toString(QUuid::WithoutBraces);
}

QString timelineId(const QString &id, const QByteArray &revision)
{
    return QUuid::createUuidV5(QUuid::fromString(id), revision).toString(QUuid::WithoutBraces);
}

}
