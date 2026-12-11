#include "LinkProcess.h"

#include <QCoreApplication>
#include <QElapsedTimer>
#include <QFileInfo>
#include <QProcess>
#ifdef Q_OS_WIN
#include <qt_windows.h>
#else
#include <signal.h>
#endif

namespace {
/** Terminates yt-dlp along with its decoder, postprocessor and JavaScript children. */
void stop(QProcess &process)
{
#ifdef Q_OS_WIN
    wchar_t systemDir[MAX_PATH]{};
    if (GetSystemDirectoryW(systemDir, MAX_PATH)) {
        const auto taskkill = QString::fromWCharArray(systemDir) + "/taskkill.exe";
        QProcess::execute(taskkill, {"/PID", QString::number(process.processId()), "/T", "/F"});
    }
#else
    ::kill(-static_cast<pid_t>(process.processId()), SIGKILL);
#endif
    process.kill();
    process.waitForFinished();
}
}

bool LinkProcess::run(const QString &tool, const QStringList &arguments, const std::atomic_bool &canceled,
                      QString *error, const Line &line, const QString &directory,
                      const QProcessEnvironment &environment, int timeoutMs)
{
    if (canceled) return false;
    QProcess process;
#ifndef Q_OS_WIN
    process.setUnixProcessParameters(QProcess::UnixProcessFlag::CreateNewSession);
#endif
    process.setWorkingDirectory(directory);
    process.setProcessEnvironment(environment);
    process.start(tool, arguments, QIODevice::ReadOnly);
    if (!process.waitForStarted(5000)) {
        *error = process.errorString();
        return false;
    }
    QByteArray pending, diagnostic;
    QElapsedTimer elapsed;
    elapsed.start();
    do {
        process.waitForFinished(100);
        pending += process.readAllStandardOutput();
        diagnostic = (diagnostic + process.readAllStandardError()).right(2000);
        for (auto end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n')) {
            if (line) line(pending.first(end).trimmed());
            pending.remove(0, end + 1);
        }
        pending = pending.right(65536);
        if (process.state() != QProcess::NotRunning && (canceled || (timeoutMs && elapsed.elapsed() > timeoutMs))) {
            stop(process);
            *error = qtTrId("media.link.processFailed").arg(QFileInfo(tool).fileName());
            return false;
        }
    } while (process.state() != QProcess::NotRunning);
    if (line && !pending.isEmpty()) line(pending.trimmed());
    if (process.exitStatus() == QProcess::NormalExit && !process.exitCode()) return !canceled;
    *error = QString::fromUtf8(diagnostic).trimmed();
    if (error->isEmpty()) *error = qtTrId("media.link.processFailed").arg(QFileInfo(tool).fileName());
    return false;
}
