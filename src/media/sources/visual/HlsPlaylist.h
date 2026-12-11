#pragma once

#include <QList>
#include <QSize>
#include <QUrl>

struct HlsPart {
    QUrl url;
    qint64 offset = 0;
    qint64 length = -1;
};

struct HlsPlaylist {
    QUrl video;
    QUrl audio;
    QSize size;
    QList<HlsPart> parts;
};

/** Restricts HLS requests, including resolved relative references, to Pinterest's video CDNs. */
bool pinterestVideoHost(const QUrl &url);
/** Reads a master or a complete, unencrypted fragmented MP4 VOD playlist. */
HlsPlaylist readHlsPlaylist(const QUrl &base, const QByteArray &manifest);
