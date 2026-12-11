#pragma once

#include "project/document/TimelineTypes.h"
#include <iterator>

namespace ProjectData {

struct MovePlan {
    QVariantList clips;
    QVariantList links;
    bool blocked = false;
};

struct DropPlan {
    MovePlan move;
    QVariantList tracks;
    QVariantList movingIds;
    QString targetTrackId;
};

/** Computes the final clip and link lists for a standard overwrite move. */
MovePlan planMove(const QVariantMap &project, const QString &clipId, qint64 inUs, const QString &trackId,
                  const QVariantList &selection = {});

/** Plans the target lane and one atomic timeline edit for a drop gesture. */
DropPlan planDrop(QVariantMap project, const QString &sourceId, bool fromBin, qint64 atUs,
                  const QString &trackId, const QString &newTrack, const QVariantList &selection);

/** Plans a bin insertion, optionally overwriting the destination of its matching stream. */
DropPlan planBinDrop(const QVariantMap &project, const QString &assetId, qint64 atUs, const QString &destination);

}
