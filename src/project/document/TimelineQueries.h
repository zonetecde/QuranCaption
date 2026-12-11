#pragma once

#include <QVariant>
#include <QUuid>

namespace ProjectData {

/** Finds the index of the entity with the given ID, or -1. */
qsizetype indexOfId(const QVariantList &entities, const QString &id);

/** Finds the named entity, or an empty map. */
QVariantMap byId(const QVariantList &entities, const QString &id);

/** Treats older tracks without a lock flag as editable. */
bool isLocked(const QVariantList &tracks, const QString &id);

/** Returns the duration of the media stream backing this occurrence. */
qint64 sourceDuration(const QVariantMap &project, const QVariantMap &clip);

/** Returns whether the managed asset represents one timeless picture. */
bool isStillImage(const QVariantMap &project, const QString &assetId);

/** Returns a new UUID in the project manifest's format. */
QString newId();

/** Derives a stable entity ID for the preview and the edit committed on release. */
QString timelineId(const QString &id, const QByteArray &revision);

}
