#pragma once
#include <QPromise>
#include <QString>
#include <QUrl>
#include <atomic>

/** Downloads the complete VOD on a worker and reports transfer progress before muxing. */
QString downloadHls(const QUrl &url, const QString &destination, const QUrl &videoUrl, const QUrl &audioUrl,
                    const std::atomic_bool &cancelled, QPromise<QString> &promise);
