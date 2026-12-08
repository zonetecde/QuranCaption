#include "FfmpegProcess.h"

#include <QElapsedTimer>
#include <QProcess>
#include <QThread>

namespace FfmpegProcess {

/** Checks cancellation in the worker thread shared by the two encoders. */
bool canceled()
{
    return QThread::currentThread()->isInterruptionRequested();
}

/** Runs FFmpeg with cancellable waits and verifies the reported video-frame count. */
bool run(const QString &ffmpeg, const QStringList &arguments, qint64 expectedFrames,
         const std::function<void(double)> &progress)
{
    QProcess process;
    process.setProgram(ffmpeg);
    process.setArguments(arguments);
    process.start(QIODevice::ReadOnly);
    if (!process.waitForStarted(3000))
        return false;

    QByteArray pending;
    qint64 frames = 0;
    QElapsedTimer idle;
    idle.start();
    do {
        process.waitForReadyRead(100);
        pending += process.readAllStandardOutput();
        process.readAllStandardError();
        for (qsizetype end; (end = pending.indexOf('\n')) >= 0; pending.remove(0, end + 1)) {
            const QByteArray line = pending.first(end);
            if (line.startsWith("frame=")) {
                const qint64 count = line.sliced(6).trimmed().toLongLong();
                if (count > frames) {
                    frames = count;
                    idle.restart();
                    progress(qMin(0.99, double(frames) / expectedFrames));
                }
            }
        }
        if (canceled() || idle.elapsed() > 30000) {
            process.kill();
            process.waitForFinished();
            return false;
        }
    } while (process.state() != QProcess::NotRunning);

    return process.exitStatus() == QProcess::NormalExit && process.exitCode() == 0 && frames == expectedFrames;
}

}
