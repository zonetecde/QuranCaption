#include "MediaCredentials.h"
#include "app/UserSettings.h"
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QUrlQuery>

void MediaCredentials::verify(const QString &provider, const QString &key)
{
    cancel();
    const auto token = key.trimmed();
    const bool hf = provider == "huggingface";
    if (token.isEmpty() || token.contains('\n') || token.contains('\r') || (!hf && provider != "pexels" && provider != "pixabay")) {
        m_error = qtTrId("media.source.invalidKey");
        emit changed();
        return;
    }
    const bool pixabay = provider == "pixabay";
    QUrl url(hf ? "https://huggingface.co/api/whoami-v2"
                : pixabay ? "https://pixabay.com/api/videos/" : "https://api.pexels.com/v1/videos/popular");
    if (!hf) {
        QUrlQuery query;
        query.addQueryItem("per_page", "3");
        if (pixabay) query.addQueryItem("key", token);
        url.setQuery(query);
    }
    QNetworkRequest request(url);
    request.setTransferTimeout(20000);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
    if (!pixabay)
        request.setRawHeader("Authorization", hf ? "Bearer " + token.toUtf8() : token.toUtf8());
    auto *reply = m_network.get(request);
    m_request = reply;
    emit changed();
    connect(reply, &QNetworkReply::finished, this, [this, reply, pixabay, hf, token, provider] {
        reply->deleteLater();
        if (m_request != reply)
            return;
        m_request.clear();
        const int status = reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        const auto json = QJsonDocument::fromJson(reply->readAll()).object();
        const bool valid = hf ? !json.value("name").toString().isEmpty() : json.value(pixabay ? "hits" : "videos").isArray();
        if (status == 200 && valid)
            return persist(provider, token);
        if (status == 401 || status == 403 || status == 400)
            m_error = qtTrId("media.source.invalidKey");
        else
            m_error = qtTrId("media.source.verificationFailed");
        emit changed();
    });
}

void MediaCredentials::remove(const QString &provider)
{
    cancel();
    persist(provider, {});
}

void MediaCredentials::persist(const QString &provider, const QString &value)
{
    if (provider == "huggingface" ? m_settings.saveCloudToken(value) : m_settings.saveMediaKey(provider, value))
        emit saved();
    else
        m_error = qtTrId("project.error.save");
    emit changed();
}

void MediaCredentials::cancel()
{
    auto reply = m_request;
    m_request.clear();
    m_error.clear();
    if (reply)
        reply->abort();
    emit changed();
}
