#pragma once

#include <QProcessEnvironment>
#include <atomic>
#include <functional>

namespace LinkTools {
struct Programs {
    QString downloader, ffmpeg, runtime;
    QProcessEnvironment environment = QProcessEnvironment::systemEnvironment();
};
using Progress = std::function<void(const QString &, double)>;
/** Resolves only FFmpeg when a desktop HLS import needs to merge separate streams. */
QString ffmpeg(const std::atomic_bool &canceled, QString *error, const Progress &progress);
/** Reuses suitable installed tools, then installs missing verified binaries in application data. */
Programs prepare(const std::atomic_bool &canceled, QString *error, const Progress &progress);
}
