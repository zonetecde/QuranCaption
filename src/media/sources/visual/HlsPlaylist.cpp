#include "HlsPlaylist.h"
#include <QHash>
#include <QRegularExpression>
#include <limits>

bool pinterestVideoHost(const QUrl &url)
{
    return url.isValid() && url.scheme() == "https" && url.port() == -1 && url.userInfo().isEmpty()
        && (url.host() == "v.pinimg.com" || url.host() == "v1.pinimg.com");
}

namespace {
/** Reads a quoted or unquoted HLS attribute without splitting quoted comma lists. */
QString attribute(const QString &line, const QString &name)
{
    const QRegularExpression pattern("(?:[:,])" + name + "=(?:\"([^\"]*)\"|([^,]*))");
    const auto match = pattern.match(line);
    return match.hasCaptured(1) ? match.captured(1) : match.captured(2);
}

/** Appends a valid media section, coalescing adjacent ranges from the same file. */
bool appendPart(QList<HlsPart> &parts, const QUrl &url, const QString &range)
{
    if (!pinterestVideoHost(url) || parts.size() >= 8192)
        return false;
    HlsPart part{url};
    if (!range.isEmpty()) {
        static const QRegularExpression syntax("^(\\d+)(?:@(\\d+))?$");
        const auto match = syntax.match(range);
        if (!match.hasMatch())
            return false;
        bool ok = false;
        part.length = match.captured(1).toLongLong(&ok);
        if (!ok || part.length < 1 || part.length > 128 * 1024 * 1024)
            return false;
        if (match.hasCaptured(2)) {
            part.offset = match.captured(2).toLongLong(&ok);
            if (!ok || part.offset > std::numeric_limits<qint64>::max() - part.length)
                return false;
        } else {
            if (parts.isEmpty() || parts.last().url != url || parts.last().length < 0)
                return false;
            part.offset = parts.last().offset + parts.last().length;
            if (part.offset > std::numeric_limits<qint64>::max() - part.length)
                return false;
        }
        if (!parts.isEmpty()) {
            auto &previous = parts.last();
            if (previous.url == url && previous.length > 0 && previous.offset + previous.length == part.offset
                && previous.length + part.length <= 8 * 1024 * 1024) {
                previous.length += part.length;
                return true;
            }
        }
    }
    parts.append(part);
    return true;
}
}

HlsPlaylist readHlsPlaylist(const QUrl &base, const QByteArray &manifest)
{
    if (!pinterestVideoHost(base) || !manifest.startsWith("#EXTM3U") || manifest.size() > 2 * 1024 * 1024)
        return {};
    HlsPlaylist result;
    QHash<QString, QUrl> audio;
    QString stream, selectedGroup, range;
    std::pair<qint64, qint64> selected{-1, -1};
    bool initialized = false, media = false, complete = false;
    for (const auto &raw : QString::fromUtf8(manifest).split('\n')) {
        const auto line = raw.trimmed();
        if (line.isEmpty())
            continue;
        if (line.startsWith("#EXT-X-MEDIA:") && attribute(line, "TYPE") == "AUDIO") {
            const QString group = attribute(line, "GROUP-ID"), uri = attribute(line, "URI");
            if (!audio.contains(group) || attribute(line, "DEFAULT") == "YES")
                audio[group] = uri.isEmpty() ? QUrl{} : base.resolved(QUrl(uri));
        } else if (line.startsWith("#EXT-X-STREAM-INF:")) {
            stream = line;
        } else if (line.startsWith("#EXT-X-MAP:")) {
            const auto uri = attribute(line, "URI");
            if (initialized || uri.isEmpty() || !appendPart(result.parts, base.resolved(QUrl(uri)), attribute(line, "BYTERANGE")))
                return {};
            initialized = true;
        } else if (line.startsWith("#EXT-X-BYTERANGE:")) {
            range = line.section(':', 1);
        } else if (line == "#EXT-X-ENDLIST") {
            complete = true;
        } else if ((line.startsWith("#EXT-X-KEY:") && attribute(line, "METHOD") != "NONE")
                   || line == "#EXT-X-DISCONTINUITY" || line == "#EXT-X-GAP") {
            return {};
        } else if (!line.startsWith('#')) {
            const auto url = base.resolved(QUrl(line));
            if (!pinterestVideoHost(url))
                return {};
            if (!stream.isEmpty()) {
                const auto rate = attribute(stream, "BANDWIDTH").toLongLong();
                const auto resolution = attribute(stream, "RESOLUTION");
                const QSize size(resolution.section('x', 0, 0).toInt(), resolution.section('x', 1).toInt());
                const auto score = std::make_pair(qint64(size.width()) * size.height(), rate);
                if (score > selected) {
                    selected = score;
                    result.video = url;
                    result.size = size;
                    selectedGroup = attribute(stream, "AUDIO");
                }
                stream.clear();
            } else {
                if (!initialized || !appendPart(result.parts, url, range))
                    return {};
                range.clear();
                media = true;
            }
        }
    }
    if (!result.video.isEmpty() && !media) {
        result.audio = audio.value(selectedGroup);
        if ((!selectedGroup.isEmpty() && !audio.contains(selectedGroup))
            || (!result.audio.isEmpty() && !pinterestVideoHost(result.audio)))
            return {};
        return result;
    }
    return media && complete ? result : HlsPlaylist{};
}
