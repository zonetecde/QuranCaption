#pragma once

#include <QHash>
#include <QUrl>
#include <QVariantMap>
#include <atomic>

namespace TimelineWav {
/** Writes the enabled timeline audio, from time zero, as a 16 kHz mono PCM WAV on the calling worker. */
bool write(const QVariantMap &project, const QHash<QString, QUrl> &assetUrls, const QString &path,
           const std::atomic_bool &canceled, QString &error, qint64 *durationUs = nullptr);
}
