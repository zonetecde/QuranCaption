#include "LinkTools.h"
#include "LinkProcess.h"
#include "LinkToolAssets.h"
#include "segmentation/local/LocalDownload.h"

#include <QCoreApplication>
#include <QDir>
#include <QLockFile>
#include <QRegularExpression>
#include <QStandardPaths>
#include <QSysInfo>
#include <QVersionNumber>

namespace {
/** Verifies the executable and the minimum versions required by yt-dlp's JavaScript options. */
bool usable(const QString &path, const QString &name, const std::atomic_bool &canceled)
{
    if (path.isEmpty() || !QFileInfo(path).isExecutable()) return false;
    QString ignored;
    QByteArray output;
    const auto flag = name.startsWith("ff") ? "-version" : "--version";
    if (!LinkProcess::run(path, {flag}, canceled, &ignored, [&](const QByteArray &line) {
            if (output.isEmpty()) output = line;
        }, {}, QProcessEnvironment::systemEnvironment(), 15000)) return false;
    static const QRegularExpression digits(R"(\d+(?:\.\d+)+)");
    auto version = QVersionNumber::fromString(digits.match(QString::fromUtf8(output)).captured());
    if (name == "deno") return version >= QVersionNumber(2, 3);
    if (name == "node") return version >= QVersionNumber(22);
    if (name == "yt-dlp") return version >= QVersionNumber(2025, 11, 12);
    return true;
}

/** Looks for an executable alongside the application and on the user's PATH. */
QString installed(const QString &name, const std::atomic_bool &canceled)
{
    QStringList paths{QStandardPaths::findExecutable(name, {QCoreApplication::applicationDirPath()}),
                      QStandardPaths::findExecutable(name)};
    paths.removeDuplicates();
    for (const auto &path : paths)
        if (usable(path, name, canceled)) return path;
    return {};
}

/** Installs a checksum-pinned executable under its release tag and reuses it on subsequent imports. */
QString resolve(const QString &name, const std::atomic_bool &canceled, QString *error, const LinkTools::Progress &progress)
{
    const auto existing = installed(name, canceled);
    if (!existing.isEmpty() || canceled) return existing;
    const auto asset = LinkToolAssets::release(name, LinkToolAssets::hostPlatform(), QSysInfo::currentCpuArchitecture());
    if (asset.url.isEmpty()) {
        *error = qtTrId("media.link.unsupported").arg(name);
        return {};
    }
    const QDir folder(QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation)
                      + "/media-tools/" + asset.url.path().section('/', -2, -2));
    const auto target = folder.filePath(name
#ifdef Q_OS_WIN
                                        + ".exe"
#endif
    );
    if (usable(target, name, canceled)) return target;
    if (!folder.mkpath(".")) {
        *error = qtTrId("media.link.installFailed").arg(name);
        return {};
    }
    QLockFile lock(target + ".lock");
    if (!lock.tryLock()) {
        *error = qtTrId("media.link.installBusy").arg(name);
        return {};
    }
    progress(qtTrId("media.link.installing").arg(name), -1);
    if (canceled || !LocalDownload::fetch(asset.url, target, asset.sha256, error, &canceled)) return {};
    QFile file(target);
    if (!file.setPermissions(file.permissions() | QFileDevice::ExeOwner) || !usable(target, name, canceled)) {
        *error = qtTrId("media.link.installFailed").arg(name);
        return {};
    }
    return target;
}
}

QString LinkTools::ffmpeg(const std::atomic_bool &canceled, QString *error, const Progress &progress)
{
    return resolve("ffmpeg", canceled, error, progress);
}

LinkTools::Programs LinkTools::prepare(const std::atomic_bool &canceled, QString *error, const Progress &progress)
{
    Programs result;
    result.downloader = resolve("yt-dlp", canceled, error, progress);
    if (result.downloader.isEmpty()) return {};
    result.ffmpeg = ffmpeg(canceled, error, progress);
    if (result.ffmpeg.isEmpty()) return {};
    const auto ffprobe = resolve("ffprobe", canceled, error, progress);
    if (ffprobe.isEmpty()) return {};
    QStringList dirs{QFileInfo(result.ffmpeg).absolutePath(), QFileInfo(ffprobe).absolutePath()};
    dirs.removeDuplicates();
    dirs << result.environment.value("PATH");
    result.environment.insert("PATH", dirs.join(QDir::listSeparator()));
    for (const auto &name : {QStringLiteral("deno"), QStringLiteral("node")}) {
        const auto path = installed(name, canceled);
        if (!path.isEmpty()) {
            result.runtime = name + ':' + path;
            return result;
        }
    }
    const auto path = resolve("qjs", canceled, error, progress);
    if (path.isEmpty()) return {};
    result.runtime = "quickjs:" + path;
    return result;
}
