#include "MediaAcquisition.h"
#include "visual/HlsDownload.h"
#include "ui/project/ProjectStore.h"
#include <QDir>
#include <QFileInfo>
#include <QNetworkReply>
#include <QRegularExpression>

void MediaAcquisition::download()
{
    const auto url = m_source.value("url").toUrl();
    if (url.scheme() != "https" || url.host().isEmpty() || !url.userInfo().isEmpty())
        return fail(qtTrId("media.source.downloadFailed"));
    m_directory = std::make_unique<QTemporaryDir>();
    QString name = QFileInfo(m_source.value("name").toString()).fileName();
    name.replace(QRegularExpression(QStringLiteral("[^a-zA-Z0-9._-]")), "_");
    m_output.setFileName(m_directory->filePath("download-" + name.right(120)));
    if (!m_directory->isValid())
        return fail(qtTrId("editor.mediaBin.copyError"));
    const auto serial = m_serial;
    emit changed();
    if (serial != m_serial)
        return;
    if (m_source.value("hls").toBool()) {
        auto *job = new HlsDownload(this);
        m_hls = job;
        connect(job, &HlsDownload::progress, this, [this, serial](qreal fraction) {
            if (m_serial == serial) {
                m_progress = fraction;
                emit changed();
            }
        });
        connect(job, &HlsDownload::finished, this, [this, serial, job](const QString &error) {
            job->deleteLater();
            if (m_hls == job)
                m_hls = nullptr;
            if (m_serial != serial)
                return;
            if (error.isEmpty())
                publish(m_output.fileName());
            else
                fail(error);
        });
        job->start(url, m_output.fileName(), m_source.value("hlsVideo").toUrl(), m_source.value("hlsAudio").toUrl());
        return;
    }
    if (!m_output.open(QIODevice::WriteOnly))
        return fail(qtTrId("editor.mediaBin.copyError"));
    QNetworkRequest request(url);
    request.setTransferTimeout(60000);
    auto *reply = m_network.get(request);
    m_reply = reply;
    reply->setReadBufferSize(512 * 1024);
    connect(reply, &QIODevice::readyRead, this, [this, reply] {
        if (m_reply != reply)
            return;
        const auto bytes = reply->readAll();
        if (m_output.write(bytes) != bytes.size())
            reply->abort();
    });
    connect(reply, &QNetworkReply::downloadProgress, this, [this, reply](qint64 received, qint64 total) {
        if (reply == m_reply && total > 0) {
            m_progress = qreal(received) / total;
            emit changed();
        }
    });
    connect(reply, &QNetworkReply::finished, this, [this, reply] {
        reply->deleteLater();
        if (m_reply != reply)
            return;
        m_reply.clear();
        const bool ok = reply->error() == QNetworkReply::NoError && m_output.size() > 0 && m_output.flush();
        m_output.close();
        if (!ok)
            return fail(qtTrId("media.source.downloadFailed"));
        publish(m_output.fileName());
    });
}
