#include "MediaPreview.h"
#include "composition/CompositionPlanner.h"
#include "ui/project/ProjectStore.h"

#include <QAudioOutput>
#include <QMediaPlayer>
#include <QVideoFrame>
#include <QVideoSink>

#include <algorithm>
#include <utility>

void MediaPreview::setVideoSink(QObject *sink)
{
    auto *videoSink = qobject_cast<QVideoSink *>(sink);
    if (m_sink == videoSink)
        return;
    if (m_sink)
        m_sink->setVideoFrame({});
    m_sink = videoSink;
    if (m_videoPlayer) {
        m_videoPlayer->setVideoSink(m_sink);
        synchronizePlayer(*m_videoPlayer, true);
    } else if (m_sink && !m_stillFrame.isNull()) m_sink->setVideoFrame(QVideoFrame(m_stillFrame));
}

void MediaPreview::refreshPlayerSources()
{
    m_stillSources.clear();
    for (const auto &entry : m_store.currentProject().value("assets").toList()) {
        const auto asset = entry.toMap();
        const auto id = asset.value("id").toString();
        if (asset.value("stillImage").toBool()) m_stillSources.insert(id, m_store.assetUrl(id));
    }
    const bool stale = std::any_of(m_players.cbegin(), m_players.cend(), [this](QMediaPlayer *player) {
        return player->source() != m_store.assetUrl(player->property("assetId").toString());
    });
    if (stale)
        synchronizePlayers({}, false);
}

void MediaPreview::synchronizePlayers(const CompositionPlanner::ActiveMedia &active, bool seek)
{
    const auto &[video, audio, pairedVideo, topVideoId] = active;
    if (m_videoPlayer && m_videoPlayer != m_players.value(topVideoId)) {
        m_videoPlayer->setVideoSink(nullptr);
        m_videoPlayer = nullptr;
        if (m_sink)
            m_sink->setVideoFrame({});
    }
    for (auto it = m_players.begin(); it != m_players.end();) {
        if (it.key() == topVideoId || pairedVideo.contains(it.key()) || audio.contains(it.key())) {
            ++it;
            continue;
        }
        QMediaPlayer *player = it.value();
        it = m_players.erase(it);
        player->stop();
        player->deleteLater();
    }
    for (const QString &id : std::as_const(pairedVideo))
        activate(video.value(id), true, true);
    const bool still = displayStill(video.value(topVideoId).value("assetId").toString());
    if (!topVideoId.isEmpty() && !pairedVideo.contains(topVideoId) && !still)
        activate(video.value(topVideoId), true, false);
    for (const QVariantMap &clip : std::as_const(audio))
        activate(clip, false, true);

    if (!m_videoPlayer && m_players.contains(topVideoId)) {
        m_videoPlayer = m_players.value(topVideoId);
        m_videoPlayer->setVideoSink(m_sink);
    }
    for (QMediaPlayer *player : std::as_const(m_players))
        synchronizePlayer(*player, seek);
}

void MediaPreview::activate(const QVariantMap &clip, bool video, bool audio)
{
    const QString id = clip.value("id").toString();
    QMediaPlayer *player = m_players.value(id);
    const bool newPlayer = !player;
    if (newPlayer) {
        player = new QMediaPlayer(this);
        player->setProperty("assetId", clip.value("assetId"));
        player->setAudioOutput(new QAudioOutput(player));
        connect(player, &QMediaPlayer::mediaStatusChanged, this,
                [this, player, id, needsAlignment = true](QMediaPlayer::MediaStatus status) mutable {
            if (status == QMediaPlayer::StalledMedia)
                needsAlignment = true;
            if (needsAlignment && (status == QMediaPlayer::LoadedMedia || status == QMediaPlayer::BufferedMedia)
                && m_players.value(id) == player) {
                needsAlignment = false;
                synchronizePlayer(*player, true);
            }
        });
        connect(player, &QMediaPlayer::errorOccurred, this, [this, player, id] {
            if (m_players.value(id) == player)
                setErrorMessage(qtTrId("editor.monitor.error"));
        });
        m_players.insert(id, player);
    }
    player->setProperty("video", video);
    player->setProperty("audio", audio);
    player->setProperty("sourceOffsetUs", clip.value("sourceInUs").toLongLong() - clip.value("inUs").toLongLong());
    if (newPlayer) {
        const QUrl source = m_store.assetUrl(clip.value("assetId").toString());
        if (source.isEmpty())
            setErrorMessage(qtTrId("editor.monitor.error"));
        else
            player->setSource(source);
    }
}

void MediaPreview::synchronizePlayer(QMediaPlayer &player, bool seek)
{
    const auto status = player.mediaStatus();
    if (status == QMediaPlayer::NoMedia || status == QMediaPlayer::LoadingMedia
        || status == QMediaPlayer::InvalidMedia)
        return;
    const int videoTrack = player.property("video").toBool() ? 0 : -1;
    if (player.playbackRate() != m_playbackRate)
        player.setPlaybackRate(m_playbackRate);
    const int audioTrack = player.property("audio").toBool() ? 0 : -1;
    if (player.activeAudioTrack() != audioTrack)
        player.setActiveAudioTrack(audioTrack);
    if (player.activeVideoTrack() != videoTrack)
        player.setActiveVideoTrack(videoTrack);
    player.audioOutput()->setMuted(audioTrack < 0);

    const qint64 target = (m_positionUs + player.property("sourceOffsetUs").toLongLong()) / 1000;
    if (status == QMediaPlayer::EndOfMedia && !seek)
        return;
    // Position notifications arrive in batches. Seeking on ordinary ticks flushes queued audio.
    if (seek) {
        // Qt seeks in milliseconds and can return the previous frame at an exact boundary.
        const bool pausedPicture = !playing() && videoTrack >= 0 && target > 0;
        const qint64 position = pausedPicture ? qMin(target + 1, qMax(0LL, player.duration() - 1)) : target;
        player.setPosition(position);
    }

    if (playing()) {
        if (player.playbackState() != QMediaPlayer::PlayingState)
            player.play();
    } else if (videoTrack >= 0 || player.playbackState() == QMediaPlayer::PlayingState) {
        player.pause();
    }
}
