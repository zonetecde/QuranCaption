#include "AndroidModels.h"
#include "segmentation/local/LocalDownload.h"

#include <QCryptographicHash>
#include <QDir>
#include <QFile>
#include <QStandardPaths>

namespace {
const QString assets = QStringLiteral("https://raw.githubusercontent.com/hussein12347/qrtt-rust/"
    "4bd4ac3376b21d75f2c62ab97b0fabd731f5faf8/bindings/flutter/qrtt/assets/");

struct ModelFile {
    const char *path;
    QString url;
    const char *sha256;
};

const ModelFile files[]{
    {"ordered_quran_phonemes.json", assets + "data/ordered_quran_phonemes.json",
        "621483542693dd5b5190abcfdc4f821abecea95d9f9ad33b1a187a80a64b7893"},
    {"ph_index.npy", assets + "data/ph_index.npy", "9943638a680d2ee922da5dc9c0ecee1200fff4395905c5270d6df06a83dcb5cb"},
    {"ref_norm_ph.txt", assets + "data/ref_norm_ph.txt", "d62db3b14001884e6d23f5d7f19544ecb3f58be530d88261eb05f127957b4015"},
    {"surah_info.json", assets + "data/surah_info.json", "e8e1f39b9fe73a121b61f9b4ec8eee4880e0f4333acf9f34671ac15ff581e77b"},
    {"onnx/tokens.txt", assets + "data/onnx/tokens.txt", "252c10687e442aa9291973065fae19fa39bcd681c4f5612ec496a647e20b43a1"},
    {"onnx/silero_vad_half.onnx", assets + "models/silero_vad_half.onnx",
        "1e0b195ad4806595ef4466f419d16fca7e4afcfc6669b8c0b5f76ea87547c769"},
    {"onnx/zipformer_p_arabic_v3.int8.onnx",
        QStringLiteral("https://github.com/Iam-Muslim/Natlu/releases/download/models-latest/zipformer_p_arabic_v3.int8.onnx"),
        "6a5ddafa9c5e5c01260d30264031b341785bdc152e9ef1d569b41c8c278508eb"}
};
}

QString AndroidModels::prepare(const std::atomic_bool &canceled, QString &error)
{
    const QDir root(QStandardPaths::writableLocation(QStandardPaths::AppLocalDataLocation) + "/alignment/qrtt-4bd4ac33");
    if (!root.mkpath("onnx")) {
        error = qtTrId("editor.alignment.local.installFailed");
        return {};
    }
    for (const auto &asset : files) {
        if (canceled)
            return {};
        const QString path = root.filePath(QLatin1String(asset.path));
        QFile existing(path);
        QCryptographicHash hash(QCryptographicHash::Sha256);
        if (existing.open(QIODevice::ReadOnly) && hash.addData(&existing) && hash.result().toHex() == asset.sha256)
            continue;
        existing.close();
        if (!LocalDownload::fetch(QUrl(asset.url), path, asset.sha256, &error, &canceled))
            return {};
    }
    return root.absolutePath();
}
