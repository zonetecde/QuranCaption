#pragma once

#include <QUrl>

namespace LinkToolAssets {
struct Asset {
    QUrl url;
    QByteArray sha256;
};
/** Selects a directly executable, checksum-pinned desktop release for the requested tool. */
Asset release(const QString &tool, const QString &os, const QString &cpu);
/** Identifies the host ABI used to resolve native release assets. */
QString hostPlatform();
}
