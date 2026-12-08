#pragma once

#include <QVariant>
#include <QSet>

namespace ProjectData {

/** Returns the same-kind lane order to use when moving a selection to another track. */
QStringList tracksForMove(const QVariantList &tracks, const QString &source, const QString &destination);

/** Applies the vertical offset to a companion clip, or returns an empty ID for an invalid lane. */
QString offsetTrack(const QVariantList &tracks, const QStringList &sameKindTracks, const QString &previous,
                    qsizetype offset);

/** Finds a lane for the occurrence, adding a new lane when its interval is occupied. */
QString availableTrack(QVariantList &tracks, const QVariantList &clips, const QString &kind,
                       qint64 in, qint64 out, const QString &preferred = {}, const QString &editing = {},
                       const QString &newTrackId = {});

}
