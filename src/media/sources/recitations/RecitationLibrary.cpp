#include "RecitationLibrary.h"
#include "subtitles/corpus/QuranCatalog.h"
#include <QJsonDocument>
#include <QNetworkDiskCache>
#include <QNetworkReply>
#include <QStandardPaths>
#include <utility>

RecitationLibrary::RecitationLibrary(QObject *parent) : QObject(parent)
{
    auto *cache = new QNetworkDiskCache(&m_network);
    cache->setCacheDirectory(QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + "/recitations");
    cache->setMaximumCacheSize(50 * 1024 * 1024);
    m_network.setCache(cache);
}

QVariantList RecitationLibrary::chapters() const { return QuranCatalog::chapters(); }

void RecitationLibrary::cancel()
{
    if (auto *reply = std::exchange(m_reply, nullptr)) {
        reply->disconnect(this);
        reply->abort();
        reply->deleteLater();
        emit changed();
    }
}

void RecitationLibrary::fail(const QString &message)
{
    m_error = message;
    emit changed();
}

void RecitationLibrary::get(const QUrl &url, Receiver receive)
{
    if (url.scheme() != "https") return fail(qtTrId("recitations.unavailable"));
    QNetworkRequest request(url);
    request.setTransferTimeout(60000);
    m_reply = m_network.get(request);
    connect(m_reply, &QNetworkReply::finished, this, [this, receive = std::move(receive)] {
        auto *reply = std::exchange(m_reply, nullptr);
        reply->deleteLater();
        if (reply->error() != QNetworkReply::NoError)
            return fail(qtTrId("recitations.requestError").arg(reply->errorString()));
        const auto object = QJsonDocument::fromJson(reply->readAll()).object();
        if (object.isEmpty()) return fail(qtTrId("recitations.unavailable"));
        receive(object);
        emit changed();
    });
    emit changed();
}


void RecitationLibrary::select(const QVariantMap &reciter, int chapter, bool aligned)
{
    cancel();
    m_error.clear();
    m_recording.clear();
    m_cues.clear();
    m_quaChapter = {};
    m_reciter = reciter;
    m_chapter = chapter;
    if (!reciter.value("chapters").toList().contains(chapter)) {
        emit changed();
        return;
    }
    if (m_provider == "Listen2Quran") return selectListen(aligned);
    selectQua(aligned);
}
