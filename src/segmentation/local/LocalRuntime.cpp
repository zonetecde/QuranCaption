#include "LocalRuntime.h"
#include "LocalCues.h"
#include "LocalPython.h"

#include <QCoreApplication>
#include <QFile>
#include <QJsonDocument>
#include <QLockFile>
#include <QStandardPaths>

QVariantList LocalRuntime::align(const QString &wavPath, QString *error, const LocalProcess::Progress &progress)
{
    const QDir root(QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation)
                    + "/aligners/qrtt-6273847");
    if (!root.mkpath(".")) {
        *error = qtTrId("editor.alignment.local.installFailed");
        return {};
    }
    QLockFile lock(root.filePath("install.lock"));
    if (!lock.tryLock()) {
        *error = qtTrId("editor.alignment.local.installBusy");
        return {};
    }
    const auto python = LocalPython::prepare(root, error, progress);
    if (python.isEmpty()) return {};
    const auto engine = root.filePath("engine");
    const auto runner = engine + "/app/src-tauri/python/local_word_timing_segmenter.py";
    QFile marker(root.filePath("ready"));
    if (!marker.exists() || !QFileInfo::exists(runner)
        || !QFileInfo::exists(engine + "/data/onnx/zipformer_p_arabic_v3.int8.onnx")
        || !QFileInfo::exists(engine + "/data/onnx/silero_vad_half.onnx")) {
        progress(qtTrId("editor.alignment.local.models"));
        QFile setup(":/QuranCaption/src/segmentation/local/setup_engine.py");
        if (!setup.open(QIODevice::ReadOnly)) {
            *error = setup.errorString();
            return {};
        }
        if (!LocalProcess::run(python, {"-I", "-c", QString::fromUtf8(setup.readAll()), engine}, error)) return {};
        progress(qtTrId("editor.alignment.local.dependencies"));
        if (!LocalProcess::run(python, {"-I", "-m", "pip", "--isolated", "install", "--no-input", "--no-cache-dir",
                                        "--disable-pip-version-check", "-r", engine + "/requirements.txt"}, error))
            return {};
        if (!marker.open(QIODevice::WriteOnly)) {
            *error = marker.errorString();
            return {};
        }
        marker.close();
    }
    lock.unlock();
    progress(qtTrId("editor.alignment.local.percent").arg(0));
    QByteArray output;
    if (!LocalProcess::run(python, {"-I", "-X", "utf8", runner, wavPath, "--fast", "--no-letters"}, error,
                           &output, progress)) return {};
    output = output.trimmed();
    const auto data = QJsonDocument::fromJson(output.sliced(output.lastIndexOf('\n') + 1));
    const auto cues = LocalCues::fromOutput(data.object());
    if (cues.isEmpty()) *error = qtTrId("editor.alignment.local.noMatches");
    return cues;
}
