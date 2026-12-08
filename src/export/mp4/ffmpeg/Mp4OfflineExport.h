#pragma once

#include <functional>

#include "composition/CompositionPlan.h"

/** Tries the Windows offline exporter and leaves publication to Mp4Export. */
bool encodeOfflineMp4(const QList<Mp4Segment> &segments, const QUrl &output, const QVariantList &clips,
                      const QSize &canvas, double fps, const QColor &background,
                      const std::function<void(double)> &progress);
