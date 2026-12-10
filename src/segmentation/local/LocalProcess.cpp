#include "LocalProcess.h"

#include <QCoreApplication>
#include <QJsonDocument>
#include <QJsonObject>
#include <QProcess>
#include <QThread>

bool LocalProcess::run(const QString &program, const QStringList &arguments, QString *error,
                       QByteArray *output, const Progress &progress)
{
    if (QThread::currentThread()->isInterruptionRequested()) return false;
    QProcess process;
    auto env = QProcessEnvironment::systemEnvironment();
    env.remove("PYTHONHOME");
    env.remove("PYTHONPATH");
    env.remove("QURAN_PROJECT_ROOT");
    env.remove("QRT_MODEL_DIR");
    env.insert("PYTHONUTF8", "1");
    process.setProcessEnvironment(env);
    process.start(program, arguments, QIODevice::ReadOnly);
    if (!process.waitForStarted(5000)) {
        *error = process.errorString();
        return false;
    }
    QByteArray pending, diagnostic, stdoutTail;
    do {
        process.waitForFinished(100);
        const auto stdoutBytes = process.readAllStandardOutput();
        if (output) output->append(stdoutBytes);
        stdoutTail = (stdoutTail + stdoutBytes).right(1500);
        pending += process.readAllStandardError();
        for (auto end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n')) {
            const auto line = pending.first(end).trimmed();
            pending.remove(0, end + 1);
            if (progress && line.startsWith("STATUS:")) {
                const auto status = QJsonDocument::fromJson(line.sliced(7)).object();
                const auto percent = status.value("progress");
                if (percent.isDouble()) progress(qtTrId("editor.alignment.local.percent").arg(percent.toInt()));
            } else if (!line.isEmpty()) diagnostic = line.right(1500);
        }
        if (QThread::currentThread()->isInterruptionRequested()) {
            process.kill();
            process.waitForFinished();
            return false;
        }
    } while (process.state() != QProcess::NotRunning);
    if (process.exitStatus() == QProcess::NormalExit && process.exitCode() == 0) return true;
    if (output) *error = QJsonDocument::fromJson(*output).object().value("error").toString();
    if (error->isEmpty()) {
        if (!pending.trimmed().isEmpty()) diagnostic = pending.trimmed().right(1500);
        *error = QString::fromUtf8(diagnostic.isEmpty() ? stdoutTail : diagnostic).trimmed();
        if (error->isEmpty()) *error = qtTrId("editor.alignment.local.processFailed").arg(process.exitCode());
    }
    return false;
}
