#pragma once

#include <QVariant>
#include <QCoreApplication>
#include <QSet>

namespace ProjectData {

/** Assigns unique display names in the manifest's track order. */
QVariantMap timelineTrackNames(const QVariantList &tracks);

}
