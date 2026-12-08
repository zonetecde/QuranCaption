#pragma once

#include <QCache>
#include <QImage>
#include <QMutex>

#include <memory>

class QQmlEngine;
class QUrl;

/** Shares thumbnail images with the QML image loader across engine reloads. */
struct ThumbnailImages {
    /** Installs an image provider with shared access to the project cache. */
    static void install(QQmlEngine &engine, const std::shared_ptr<ThumbnailImages> &images);
    /** Returns an image provider URL when the image associated with the key is ready. */
    QUrl url(const QString &key);

    QMutex mutex;
    QCache<QString, QImage> frames{512};
};
