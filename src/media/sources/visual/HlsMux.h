#pragma once

#include <QString>
#include <atomic>

/** Combines downloaded video and audio tracks into a locally readable MP4 without re-encoding. */
QString muxHlsTracks(const QString &video, const QString &audio, const QString &output, const std::atomic_bool &cancelled);
