#include "HlsTransfer.h"
#include "HlsMux.h"
#include "HlsPlaylist.h"
#include <QCoreApplication>
#include <QDeadlineTimer>
#include <QEventLoop>
#include <QFile>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QTemporaryDir>
#include <QTimer>

namespace {
/** Holds the worker-local network manager, transfer budget and interruption flag. */
struct Transfer {
    /** Shares the owner's cancellation flag with each worker-local request. */
    Transfer(const std::atomic_bool &flag, QPromise<QString> &result) : cancelled(flag), promise(result) {}
    QNetworkAccessManager network;
    const std::atomic_bool &cancelled;
    QPromise<QString> &promise;
    qint64 completed = 0;
    bool knownSizes = false;
    QDeadlineTimer deadline{10 * 60 * 1000};
    qint64 bytes = 0;
};

/** Reads a complete response or an exact byte range with bounded memory and time. */
QByteArray fetch(Transfer &job, const HlsPart &part, qint64 limit, qint64 units = 0)
{
    if (!pinterestVideoHost(part.url) || job.cancelled || job.deadline.hasExpired())
        return {};
    QNetworkRequest request(part.url);
    request.setTransferTimeout(20000);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::SameOriginRedirectPolicy);
    const auto range = QByteArray::number(part.offset) + "-" + QByteArray::number(part.offset + part.length - 1);
    if (part.length > 0) {
        request.setRawHeader("Range", "bytes=" + range);
        limit = part.length;
    }
    const std::unique_ptr<QNetworkReply> reply(job.network.get(request));
    reply->setReadBufferSize(128 * 1024);
    QByteArray data;
    QEventLoop loop;
    QTimer interrupt;
    QObject::connect(&interrupt, &QTimer::timeout, &loop, [&] {
        if (job.cancelled || job.deadline.hasExpired())
            reply->abort();
    });
    QObject::connect(reply.get(), &QIODevice::readyRead, &loop, [&] {
        const auto chunk = reply->readAll();
        job.bytes += chunk.size();
        if (chunk.size() > limit - data.size() || job.bytes > 1024LL * 1024 * 1024)
            reply->abort();
        else
            data.append(chunk);
    });
    if (units > 0) {
        QObject::connect(reply.get(), &QNetworkReply::downloadProgress, &loop, [&](qint64 received, qint64 total) {
            if (total > 0)
                job.promise.setProgressValue(int(job.completed + units * qBound(0., double(received) / total, 1.)));
        });
    }
    QObject::connect(reply.get(), &QNetworkReply::finished, &loop, &QEventLoop::quit);
    interrupt.start(100);
    if (!reply->isFinished())
        loop.exec();
    const int status = reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
    if (reply->error() != QNetworkReply::NoError || job.cancelled)
        return {};
    if (part.length > 0 && (status != 206 || data.size() != part.length
                            || !reply->rawHeader("Content-Range").startsWith("bytes " + range + "/")))
        return {};
    return data;
}

/** Loads one playlist before interpreting any of its nested references. */
HlsPlaylist playlist(Transfer &job, const QUrl &url)
{
    return readHlsPlaylist(url, fetch(job, {url}, 2 * 1024 * 1024));
}

/** Assembles a track from its initialization section and every VOD segment in order. */
bool downloadTrack(Transfer &job, const HlsPlaylist &track, const QString &path)
{
    QFile file(path);
    if (track.parts.isEmpty() || !file.open(QIODevice::WriteOnly))
        return false;
    for (const auto &part : track.parts) {
        const qint64 units = job.knownSizes ? part.length : 1000;
        const auto bytes = fetch(job, part, 128 * 1024 * 1024, units);
        if (bytes.isEmpty() || file.write(bytes) != bytes.size())
            return false;
        job.completed += units;
        job.promise.setProgressValue(int(job.completed));
    }
    return file.flush();
}

}

QString downloadHls(const QUrl &url, const QString &destination, const QUrl &videoUrl, const QUrl &audioUrl,
                 const std::atomic_bool &cancelled, QPromise<QString> &promise)
{
    Transfer job(cancelled, promise);
    HlsPlaylist master;
    master.video = videoUrl;
    master.audio = audioUrl;
    if (videoUrl.isEmpty())
        master = playlist(job, url);
    const auto video = master.video.isEmpty() ? master : playlist(job, master.video);
    const bool separateAudio = !master.audio.isEmpty();
    const auto audio = separateAudio ? playlist(job, master.audio) : HlsPlaylist{};
    if (video.parts.isEmpty() || (separateAudio && audio.parts.isEmpty()))
        return qtTrId("visual.hlsFormat");
    const auto parts = video.parts + audio.parts;
    qint64 bytes = 0;
    for (const auto &part : parts) {
        if (part.length < 1 || part.length > 1024LL * 1024 * 1024 - bytes) {
            bytes = 0;
            break;
        }
        bytes += part.length;
    }
    job.knownSizes = bytes > 0;
    promise.setProgressRange(0, int(job.knownSizes ? bytes : parts.size() * 1000));
    QTemporaryDir directory;
    const auto picture = directory.filePath("video.mp4"), sound = directory.filePath("audio.mp4");
    if (!directory.isValid() || !downloadTrack(job, video, picture) || (separateAudio && !downloadTrack(job, audio, sound)))
        return qtTrId("visual.hlsFailed");
    QString ready = picture;
    if (separateAudio) {
        ready = directory.filePath("combined.mp4");
        const auto error = muxHlsTracks(picture, sound, ready, cancelled);
        if (!error.isEmpty())
            return error;
    }
    return !cancelled && QFile::rename(ready, destination) ? QString{} : qtTrId("visual.hlsFailed");
}
