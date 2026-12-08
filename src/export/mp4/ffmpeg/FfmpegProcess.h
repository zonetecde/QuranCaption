#pragma once

#include <QStringList>

#include <functional>

namespace FfmpegProcess {
/** Returns whether the export thread received a cancellation request. */
bool canceled();
/** Runs FFmpeg and verifies the frame count reported by its progress output. */
bool run(const QString &ffmpeg, const QStringList &arguments, qint64 expectedFrames,
         const std::function<void(double)> &progress);
}
