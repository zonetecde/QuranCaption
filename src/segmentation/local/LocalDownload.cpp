#include "LocalDownload.h"

#include <QCoreApplication>
#include <QCryptographicHash>
#include <QEventLoop>
#include <QNetworkAccessManager>
#include <QNetworkReply>
#include <QSaveFile>
#include <QThread>
#include <QTimer>

bool LocalDownload::fetch(const QUrl &url, const QString &target, const QByteArray &sha256Hex,
                          QString *error, const std::atomic_bool *canceled)
{
    QSaveFile file(target);
    if (!file.open(QIODevice::WriteOnly)) {
        *error = file.errorString();
        return false;
    }
    QNetworkAccessManager network;
    QNetworkRequest request(url);
    request.setTransferTimeout(60000);
    auto *reply = network.get(request);
    QCryptographicHash hash(QCryptographicHash::Sha256);
    QEventLoop loop;
    QTimer interrupt;
    const auto read = [&] {
        const auto bytes = reply->readAll();
        if (file.write(bytes) != bytes.size()) {
            *error = file.errorString();
            reply->abort();
        } else {
            hash.addData(bytes);
        }
    };
    QObject::connect(reply, &QNetworkReply::readyRead, &loop, read);
    QObject::connect(reply, &QNetworkReply::finished, &loop, &QEventLoop::quit);
    QObject::connect(&interrupt, &QTimer::timeout, &loop, [&] {
        if ((canceled && canceled->load()) || QThread::currentThread()->isInterruptionRequested())
            reply->abort();
    });
    interrupt.start(100);
    loop.exec();
    if (reply->error() != QNetworkReply::NoError) {
        if (error->isEmpty()) *error = reply->errorString();
        return false;
    }
    read();
    if (!error->isEmpty()) return false;
    if (hash.result().toHex() != sha256Hex) {
        *error = qtTrId("editor.alignment.local.checksum");
        return false;
    }
    if (!file.commit()) {
        *error = file.errorString();
        return false;
    }
    return true;
}
