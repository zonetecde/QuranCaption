#include "AndroidAligner.h"
#include "AndroidModels.h"
#include "segmentation/local/LocalCues.h"

#include <QFile>
#include <QFutureWatcher>
#include <QJsonDocument>
#include <QLibrary>
#include <QSemaphore>
#include <QtConcurrentRun>

namespace {
using Result = std::pair<QVariantList, QString>;

/** Uses the published QRTT C ABI and releases both the native engine and its JSON result. */
Result alignFile(const QString &data, const QString &wav)
{
    QLibrary ort("onnxruntime"), engine("qrtt_vad");
    const auto version = reinterpret_cast<quint32 (*)()>(engine.resolve("qrtt_abi_version"));
    const auto open = reinterpret_cast<void *(*)(const char *, const char *, float, qint32)>(engine.resolve("qrtt_engine_new"));
    const auto run = reinterpret_cast<char *(*)(const void *, const char *)>(engine.resolve("qrtt_run_file"));
    const auto close = reinterpret_cast<void (*)(void *)>(engine.resolve("qrtt_engine_free"));
    const auto freeString = reinterpret_cast<void (*)(char *)>(engine.resolve("qrtt_string_free"));
    if (!version || version() != 1 || !open || !run || !close || !freeString || !ort.resolve("OrtGetApiBase"))
        return {{}, qtTrId("segmentation.android.runtimeError")};
    void *handle = open(QFile::encodeName(data).constData(), "hafs", 4, 2);
    if (!handle)
        return {{}, qtTrId("segmentation.android.runtimeError")};
    char *raw = run(handle, QFile::encodeName(wav).constData());
    close(handle);
    const auto result = QJsonDocument::fromJson(raw ? QByteArray::fromRawData(raw, qstrlen(raw)) : QByteArray{}).object();
    freeString(raw);
    if (!result.value("ok").toBool())
        return {{}, result.value("error").toString(qtTrId("segmentation.android.runtimeError"))};
    const auto output = result.value("artifacts").toObject().value("output.json").toObject();
    auto cues = LocalCues::fromOutput(output);
    return {cues, cues.isEmpty() ? qtTrId("editor.alignment.local.noMatches") : QString{}};
}
}

AndroidAligner::~AndroidAligner() { cancel(); }

void AndroidAligner::cancel()
{
    if (m_canceled)
        m_canceled->store(true);
}

void AndroidAligner::start(const QString &wavPath)
{
    cancel();
    auto stop = m_canceled = std::make_shared<std::atomic_bool>(false);
    auto *watcher = new QFutureWatcher<Result>(this);
    connect(watcher, &QFutureWatcher<Result>::progressTextChanged, this, [this, stop](const QString &text) {
        if (!*stop)
            emit progress(text);
    });
    connect(watcher, &QFutureWatcher<Result>::finished, this, [this, watcher, stop] {
        watcher->deleteLater();
        if (*stop)
            return;
        auto [cues, error] = watcher->result();
        if (error.isEmpty())
            emit finished(cues);
        else
            emit failed(error);
    });
    watcher->setFuture(QtConcurrent::run([stop, wavPath](QPromise<Result> &promise) {
        static QSemaphore engine(1);
        while (!engine.tryAcquire(1, 100)) {
            if (*stop)
                return;
        }
        QSemaphoreReleaser release(engine);
        if (*stop)
            return;
        promise.setProgressRange(0, 2);
        promise.setProgressValueAndText(1, qtTrId("editor.alignment.local.models"));
        QString error;
        const QString data = AndroidModels::prepare(*stop, error);
        if (*stop)
            return;
        if (data.isEmpty()) {
            promise.addResult(Result{{}, error});
            return;
        }
        promise.setProgressValueAndText(2, qtTrId("segmentation.android.running"));
        promise.addResult(alignFile(data, wavPath));
    }));
}
