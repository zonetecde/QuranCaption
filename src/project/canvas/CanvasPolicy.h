#pragma once

#include <QVariant>

namespace CanvasPolicy {
/** Proposes a canvas matching the earliest placed video when its format differs. */
QVariantMap offer(const QVariantMap &project);
}
