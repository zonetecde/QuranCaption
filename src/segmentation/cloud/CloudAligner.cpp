#include "CloudAligner.h"
#include "CloudAlignment.h"

#include <QCoreApplication>
#include <QFile>
#include <QHttpMultiPart>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <utility>

namespace {
/** Adds a form value using the same pause padding as the V3 cloud integration. */
void appendField(QHttpMultiPart &form, const QByteArray &name, const QByteArray &value)
{
    QHttpPart part;
    part.setRawHeader("Content-Disposition", "form-data; name=\"" + name + "\"");
    part.setBody(value);
    form.append(part);
}
}

CloudAligner::CloudAligner(const AlignmentSettings &settings, QObject *parent, QUrl endpoint)
    : AlignmentProvider(parent), m_settings(settings), m_endpoint(std::move(endpoint)) {}

void CloudAligner::start(const QString &wavPath)
{
    cancel();
    auto *form = new QHttpMultiPart(QHttpMultiPart::FormDataType);
    m_audio = new QFile(wavPath, form);
    if (!m_audio->open(QIODevice::ReadOnly) || !m_audio->size()) {
        delete form;
        m_audio = nullptr;
        emit failed(qtTrId("segmentation.cloud.audioError"));
        return;
    }

    QHttpPart audio;
    audio.setRawHeader("Content-Disposition", "form-data; name=\"audio\"; filename=\"audio.wav\"");
    audio.setRawHeader("Content-Type", "audio/wav");
    audio.setBodyDevice(m_audio);
    form->append(audio);
    appendField(*form, "model_name", m_settings.model.toLatin1());
    appendField(*form, "device", m_settings.device.toLatin1());
    appendField(*form, "pad_left_ms", QByteArray::number(m_settings.startEarlierMs));
    appendField(*form, "pad_right_ms", QByteArray::number(m_settings.endLaterMs));

    QNetworkRequest request(m_endpoint);
    request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::SameOriginRedirectPolicy);
    if (!m_settings.token.isEmpty())
        request.setRawHeader("Authorization", "Bearer " + m_settings.token.toUtf8());
    request.setRawHeader("Accept", "text/event-stream");
    request.setTransferTimeout(120000);
    m_reply = m_network.post(request, form);
    form->setParent(m_reply);
    connect(m_reply, &QNetworkReply::readyRead, this, &CloudAligner::readEvents);
    connect(m_reply, &QNetworkReply::finished, this, &CloudAligner::complete);
    emit progress(qtTrId("segmentation.cloud.uploading"));
}

void CloudAligner::readEvents()
{
    if (m_reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() != 200)
        return;
    while (m_reply && m_reply->canReadLine()) {
        const auto line = m_reply->readLine().trimmed();
        if (line.startsWith("event:")) {
            m_event = line.mid(6).trimmed();
            continue;
        }
        if (!line.startsWith("data:"))
            continue;
        const auto data = QJsonDocument::fromJson(line.mid(5)).object();
        if (m_event == "progress") {
            const auto step = data.value("step").toInt(), steps = data.value("steps").toInt();
            emit progress(qtTrId("segmentation.cloud.progress").arg(step).arg(steps));
        } else if (m_event == "error") {
            m_error = data.value("message").toString();
        } else if (m_event == "result") {
            m_cues = CloudAlignment::cues(data);
        }
    }
}

void CloudAligner::complete()
{
    readEvents();
    if (!m_reply)
        return;
    if (m_reply->error() != QNetworkReply::NoError) {
        const auto response = QJsonDocument::fromJson(m_reply->readAll()).object();
        m_error = response.value("message").toString(m_reply->errorString());
    }
    const auto cues = m_cues;
    const auto error = m_error;
    cancel();
    if (!error.isEmpty())
        emit failed(qtTrId("segmentation.cloud.failed").arg(error));
    else if (cues.isEmpty())
        emit failed(qtTrId("segmentation.cloud.noResult"));
    else
        emit finished(cues);
}

void CloudAligner::cancel()
{
    if (m_reply) {
        m_reply->disconnect(this);
        if (!m_reply->isFinished())
            m_reply->abort();
        m_audio->close();
        m_reply->deleteLater();
        m_reply = nullptr;
        m_audio = nullptr;
    }
    m_event.clear();
    m_error.clear();
    m_cues.clear();
}
