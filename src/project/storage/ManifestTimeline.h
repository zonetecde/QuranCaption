#pragma once

#include <QDir>
#include <QJsonArray>
#include <QJsonObject>

namespace ProjectData {

/** Checks timeline references, timing, media source bounds and A/V links. */
bool validTimeline(const QJsonObject &project);

}
