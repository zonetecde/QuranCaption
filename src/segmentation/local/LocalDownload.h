#pragma once

#include <QByteArray>
#include <QString>
#include <QUrl>
#include <atomic>

namespace LocalDownload {
/** Streams a verified HTTPS asset to its final path on the calling worker thread. */
bool fetch(const QUrl &url, const QString &target, const QByteArray &sha256Hex, QString *error,
           const std::atomic_bool *canceled = nullptr);
}
