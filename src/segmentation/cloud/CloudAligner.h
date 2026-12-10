#pragma once

#include "segmentation/AlignmentProvider.h"

#include "segmentation/AlignmentSettings.h"
#include <QNetworkAccessManager>

class QFile;
class QNetworkReply;

/** Uploads a timeline mix and follows the Quranic Universal Aligner event stream. */
class CloudAligner final : public AlignmentProvider
{
public:
    /** Captures the cloud configuration for this request. */
    CloudAligner(const AlignmentSettings &settings, QObject *parent, QUrl endpoint = QUrl(QStringLiteral(
        "https://qud-technologies-quranic-universal-aligner.hf.space/api/v1/align/audio/stream")));

    /** Submits the prepared WAV without loading the complete recording into memory. */
    void start(const QString &wavPath) override;
    /** Aborts the active transfer and immediately releases the temporary WAV. */
    void cancel() override;

private:
    /** Consumes complete event lines as they arrive, including after the final read. */
    void readEvents();
    /** Releases request resources before notifying the caller of the outcome. */
    void complete();

    const AlignmentSettings m_settings;
    const QUrl m_endpoint;
    QNetworkAccessManager m_network;
    QNetworkReply *m_reply = nullptr;
    QFile *m_audio = nullptr;
    QByteArray m_event;
    QString m_error;
    QVariantList m_cues;
};
