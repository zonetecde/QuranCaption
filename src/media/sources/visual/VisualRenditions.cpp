#include "VisualRenditions.h"
#include "HlsPlaylist.h"
#include <QNetworkReply>

VisualRenditions::VisualRenditions(VisualPage page, std::function<void(VisualPage)> done, QObject *parent)
    : QObject(parent), m_page(std::move(page)), m_done(std::move(done)) {}

void VisualRenditions::resolve()
{
    while (m_active < 4 && m_index < m_page.items.size()) {
        const auto index = m_index++;
        const auto item = m_page.items.at(index).toMap();
        if (item.value("hls").toBool())
            inspect(index, item.value("url").toUrl());
    }
    if (m_active == 0) {
        m_page.items.removeAll(QVariant{});
        m_page.valid = !m_page.items.isEmpty() || !m_failed;
        m_done(std::move(m_page));
    }
}

void VisualRenditions::inspect(qsizetype index, const QUrl &url)
{
    ++m_active;
    QNetworkRequest request(url);
    request.setTransferTimeout(15000);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::SameOriginRedirectPolicy);
    auto *reply = m_network.get(request);
    reply->setReadBufferSize(64 * 1024);
    auto data = std::make_shared<QByteArray>();
    connect(reply, &QIODevice::readyRead, this, [reply, data] {
        data->append(reply->readAll());
        if (data->size() > 2 * 1024 * 1024)
            reply->abort();
    });
    connect(reply, &QNetworkReply::finished, this, [this, index, reply, data] {
        --m_active;
        reply->deleteLater();
        const auto master = readHlsPlaylist(reply->url(), *data);
        if (reply->error() != QNetworkReply::NoError || (master.video.isEmpty() && master.parts.isEmpty())) {
            m_page.items[index] = {};
            m_failed = true;
        } else {
            auto item = m_page.items.at(index).toMap();
            item["width"] = qMax(0, master.size.width());
            item["height"] = qMax(0, master.size.height());
            item["hlsVideo"] = master.video.toString();
            item["hlsAudio"] = master.audio.toString();
            m_page.items[index] = item;
        }
        resolve();
    });
}
