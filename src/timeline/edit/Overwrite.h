#pragma once

#include "project/document/TimelineTypes.h"
#include <QSet>

namespace ProjectData {

struct MovePlan;
using OverwriteSpans = QHash<QString, QList<Span>>;

/** Detects an overwrite that would change a protected clip or its link. */
bool canOverwrite(const QVariantMap &project, const QHash<QString, QVariantMap> &moved,
                  const OverwriteSpans &overwritten);

/** Removes covered portions and keeps the timing of the surviving media and subtitle fragments. */
MovePlan overwriteClips(const QVariantMap &project, const QHash<QString, QVariantMap> &moved,
                        OverwriteSpans overwritten);

}
