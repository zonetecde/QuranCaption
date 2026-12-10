#pragma once

#include "CompositionPlan.h"

#include <QHash>
#include <QSet>

#include <functional>

namespace CompositionPlanner {

/** Describes the visible picture and every source needed at the monitor playhead. */
struct ActiveMedia {
    QHash<QString, QVariantMap> video;
    QHash<QString, QVariantMap> audio;
    QSet<QString> pairedVideo;
    QString topVideoId;
};

/** Finds the active picture and sounds, keeping aligned links on one decoder clock. */
ActiveMedia at(const QVariantMap &project, qint64 positionUs);
/** Resolves the video and audio spans and captions on the requested output range. */
CompositionPlan forExport(const QVariantMap &project, const std::function<QUrl(const QString &)> &assetUrl,
                          qint64 inUs, qint64 outUs, bool audioOnly = false);

}
