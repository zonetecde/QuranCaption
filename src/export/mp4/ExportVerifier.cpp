#include "ExportJob.h"

#include <QMediaPlayer>
#include <QTimer>

void ExportJob::verify(const QString &temporaryFile, qint64 expectedUs, double fps)
{
    auto *player = new QMediaPlayer(this);
    m_probe = player;
    /** Rejects the candidate once if probing fails. */
    const auto failVerification = [this, player] {
        if (m_probe == player)
            finish(qtTrId("editor.export.verifyError"));
    };
    connect(player, &QMediaPlayer::mediaStatusChanged, this,
            [this, player, temporaryFile, expectedUs, fps, failVerification](QMediaPlayer::MediaStatus status) {
        if (m_probe != player || status != QMediaPlayer::LoadedMedia)
            return;
        if (!player->hasVideo() || !player->hasAudio()
            || qAbs(expectedUs - player->duration() * 1000) > qRound64(1000000 / fps)) {
            failVerification();
            return;
        }
        m_probe = nullptr;
        player->setSource({});
        player->deleteLater();
        if (m_destination.isEmpty()) {
            m_retryStage = m_stage;
            finish();
        } else {
            publish(temporaryFile);
        }
    });
    connect(player, &QMediaPlayer::errorOccurred, this, failVerification);
    QTimer::singleShot(10000, player, failVerification);
    player->setSource(QUrl::fromLocalFile(temporaryFile));
}
