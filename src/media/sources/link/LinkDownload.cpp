#include "LinkDownload.h"
#include "LinkProcess.h"

#include <QCoreApplication>
#include <QFile>
#include <QJsonDocument>
#include <QJsonObject>
#include <QTemporaryDir>
#include <QUuid>

QVariantMap LinkDownload::fetch(const QStringList &arguments, const QVariantMap &options, const std::atomic_bool &canceled,
                                QString *error, const LinkTools::Progress &progress)
{
    const auto tools = LinkTools::prepare(canceled, error, progress);
    if (tools.downloader.isEmpty() || canceled) return {};
    QTemporaryDir stage;
    if (!stage.isValid()) {
        *error = stage.errorString();
        return {};
    }
    const auto downloading = qtTrId("media.link.downloading");
    progress(downloading, -1);
    QJsonObject metadata;
    const auto line = [&](const QByteArray &text) {
        if (text.startsWith("RESULT:")) metadata = QJsonDocument::fromJson(text.mid(7)).object();
        if (text.startsWith("PROGRESS:") && text.endsWith('%')) {
            bool ok;
            const auto percent = text.mid(9, text.size() - 10).trimmed().toDouble(&ok);
            if (ok) progress(downloading, qBound(0., percent / 100, 1.));
        }
    };
    QStringList args{"--js-runtimes", tools.runtime, "--remote-components", "ejs:github"};
    if (!LinkProcess::run(tools.downloader, args + arguments, canceled, error, line, stage.path(), tools.environment))
        return {};
    const auto mode = options.value("mode").toString();
    const QString extension = mode == "audio" ? ".mp3" : ".mp4";
    auto file = stage.filePath("media" + extension);
    if (metadata.isEmpty() || !QFileInfo(file).isFile() || QFileInfo(file).size() == 0) {
        *error = qtTrId("media.link.noOutput");
        return {};
    }
    if (mode == "video_no_audio" && metadata.value("acodec").toString() != "none") {
        progress(qtTrId("media.link.finishing"), -1);
        const auto silent = stage.filePath("silent.mp4");
        if (!LinkProcess::run(tools.ffmpeg, {"-nostdin", "-v", "error", "-i", file, "-map", "0:v:0",
                              "-c:v", "copy", "-an", silent}, canceled, error)) return {};
        file = silent;
    }
    const auto staged = QDir::temp().filePath("qc-link-" + QUuid::createUuid().toString(QUuid::WithoutBraces) + extension);
    if (canceled) return {};
    QFile completed(file);
    if (!completed.rename(staged)) {
        *error = completed.errorString();
        return {};
    }
    const auto url = arguments.last();
    return {{"localFile", staged}, {"provider", "yt-dlp"}, {"sourceId", metadata.value("id").toString()},
            {"pageUrl", metadata.value("webpage_url").toString(url)}, {"sourceUrl", url},
            {"author", metadata.value("uploader").toString()}, {"variant", options},
            {"name", metadata.value("title").toString(QUrl(url).host()) + extension}};
}
