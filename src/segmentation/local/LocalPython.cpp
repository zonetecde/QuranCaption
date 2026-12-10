#include "LocalPython.h"
#include "LocalDownload.h"

#include <QCoreApplication>
#include <QFileInfo>
#include <QStandardPaths>
#include <QSysInfo>
#include <QTemporaryDir>
#include <QThread>

namespace {
/** Returns the executable inside a private CPython distribution or virtual environment. */
QString executable(const QString &directory, bool venv)
{
#ifdef Q_OS_WIN
    return QDir(directory).filePath(venv ? "Scripts/python.exe" : "python.exe");
#else
    Q_UNUSED(venv);
    return QDir(directory).filePath("bin/python3");
#endif
}

/** Chooses the verified standalone release for desktops without a usable system Python. */
QPair<QString, QByteArray> runtimeAsset()
{
    const auto arch = QSysInfo::currentCpuArchitecture();
#ifdef Q_OS_WIN
    if (arch == "x86_64" || arch == "arm64")
        return {"x86_64-pc-windows-msvc", "1f61b4b9e48e99514977da02067d56042fa98d489d838e67b8916ad7fea08edb"};
#elif defined(Q_OS_MACOS)
    if (arch == "arm64") return {"aarch64-apple-darwin", "edec2309e3b07ea0c54a5962965018a0f87fd33b61b8fe6b04c002687caebe3a"};
    if (arch == "x86_64") return {"x86_64-apple-darwin", "c55d6f6f31c2d2a6089736e5322717f2788b32e65e09ef52490db2aebbacef2b"};
#elif defined(Q_OS_LINUX)
    if (arch == "arm64") return {"aarch64-unknown-linux-gnu", "e05b8097c9b8e772bbb51b8c92bc4b6fb8a8849ec40ff9eea452eede5d017592"};
    if (arch == "x86_64") return {"x86_64-unknown-linux-gnu", "c1f4fc504368f6dc26d486edf0a0ba49e5dbf0edaab4de11e66ff713df8c4203"};
#endif
    return {};
}
}

QString LocalPython::prepare(const QDir &root, QString *error, const LocalProcess::Progress &progress)
{
    const auto standaloneDir = root.filePath("python");
    const auto standalone = executable(standaloneDir, false);
    if (QFileInfo::exists(standalone)) return standalone;
    const auto venvDir = root.filePath("env");
    const auto venv = executable(venvDir, true);
    QString ignored;
    const QString probe = "import struct,sys,venv,ensurepip; "
                          "sys.exit(not ((3,11) <= sys.version_info[:2] <= (3,12) and struct.calcsize('P') == 8))";
    if (QFileInfo::exists(venv) && LocalProcess::run(venv, {"-I", "-m", "pip", "--version"}, &ignored)) return venv;
    progress(qtTrId("editor.alignment.local.python"));
    for (const auto &name : {QStringLiteral("python3"), QStringLiteral("python")}) {
        const auto candidate = QStandardPaths::findExecutable(name);
        if (candidate.isEmpty() || candidate.contains("WindowsApps", Qt::CaseInsensitive)) continue;
#ifdef Q_OS_MACOS
        if (candidate == "/usr/bin/python3" && !QFileInfo::exists("/Library/Developer/CommandLineTools/usr/bin/python3"))
            continue;
#endif
        if (LocalProcess::run(candidate, {"-I", "-c", probe}, &ignored)
            && LocalProcess::run(candidate, {"-I", "-m", "venv", venvDir}, &ignored)) return venv;
        if (QThread::currentThread()->isInterruptionRequested()) return {};
    }
    const auto asset = runtimeAsset();
    if (asset.first.isEmpty()) {
        *error = qtTrId("editor.alignment.local.unsupported");
        return {};
    }
    QTemporaryDir stage(root.filePath("install-XXXXXX"));
    if (!stage.isValid()) {
        *error = stage.errorString();
        return {};
    }
    const auto url = QUrl("https://github.com/astral-sh/python-build-standalone/releases/download/20261208/"
                          "cpython-3.11.18%2B20261208-" + asset.first + "-install_only_stripped.tar.gz");
    const auto archive = stage.filePath("python.tar.gz");
    if (!LocalDownload::fetch(url, archive, asset.second, error)
        || !LocalProcess::run("tar", {"-xf", archive, "-C", stage.path()}, error)) return {};
    if (!QFileInfo::exists(executable(stage.filePath("python"), false))
        || !QDir().rename(stage.filePath("python"), standaloneDir)) {
        *error = qtTrId("editor.alignment.local.installFailed");
        return {};
    }
    return standalone;
}
