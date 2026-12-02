#include "MediaPreview.h"
#include "ProjectStore.h"

#include <QAudioOutput>
#include <QMediaPlayer>
#include <QSet>
#include <QVideoFrame>
#include <QVideoSink>

#include <algorithm>

MediaPreview::MediaPreview(ProjectStore &store, QObject *parent)
    : QObject(parent), m_store(store)
{
    m_tick.setInterval(15);
    m_tick.setTimerType(Qt::PreciseTimer);
    connect(&store, &ProjectStore::currentProjectChanged, this, &MediaPreview::projectChanged);
    connect(&m_tick, &QTimer::timeout, this, [this] {
        synchronize(qMin(m_clockOriginUs + m_clock.nsecsElapsed() / 1000, m_durationUs));
        if (m_positionUs == m_durationUs) {
            m_tick.stop();
            emit playingChanged();
        }
    });
    projectChanged();
}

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
    }
}

void MediaPreview::seek(qint64 positionUs)
{
    const qint64 target = qMax(0LL, positionUs);
    const bool stopAtEnd = playing() && target >= m_durationUs;
    if (stopAtEnd)
        m_tick.stop();
    m_clockOriginUs = target;
    m_clock.restart();
    synchronize(target, true);
    if (stopAtEnd)
        emit playingChanged();
}

void MediaPreview::togglePlayback()
{
    if (m_durationUs == 0)
        return;
    if (playing()) {
        m_tick.stop();
        synchronize(m_positionUs);
    } else {
        setErrorMessage({});
        m_tick.start();
        seek(m_positionUs >= m_durationUs ? 0 : m_positionUs);
    }
    emit playingChanged();
}

void MediaPreview::projectChanged()
{
    const QVariantMap project = m_store.currentProject();
    const bool switched = project.value("id") != m_project.value("id");
    const bool wasPlaying = playing();
    if (switched)
        m_tick.stop();
    m_project = project;
    setErrorMessage({});

    qint64 duration = 0;
    const QVariantList clips = project.value("clips").toList();
    for (const QVariant &entry : clips)
        duration = qMax(duration, entry.toMap().value("outUs").toLongLong());
    const bool durationDidChange = duration != m_durationUs;
    m_durationUs = duration;
    if (duration == 0)
        m_tick.stop();
    seek(switched ? 0 : m_positionUs);
    if (durationDidChange)
        emit durationChanged();
    if (wasPlaying && (switched || duration == 0))
        emit playingChanged();
}

void MediaPreview::synchronize(qint64 positionUs, bool seek)
{
    const bool moved = m_positionUs != positionUs;
    m_positionUs = positionUs;
    const QVariantList tracks = m_project.value("tracks").toList();
    QHash<QString, qsizetype> videoOrder;
    for (qsizetype i = 0; i < tracks.size(); ++i) {
        const QVariantMap track = tracks[i].toMap();
        if (track.value("kind").toString() == "video")
            videoOrder.insert(track.value("id").toString(), i);
    }

    QHash<QString, QVariantMap> video;
    QHash<QString, QVariantMap> audio;
    QString topVideoId;
    qsizetype top = -1;
    const QVariantList clips = m_project.value("clips").toList();
    for (const QVariant &entry : clips) {
        const QVariantMap clip = entry.toMap();
        if (positionUs < clip.value("inUs").toLongLong() || positionUs >= clip.value("outUs").toLongLong())
            continue;
        const QString id = clip.value("id").toString();
        const qsizetype order = videoOrder.value(clip.value("trackId").toString(), -1);
        if (order < 0) {
            audio.insert(id, clip);
        } else {
            video.insert(id, clip);
            if (order >= top) {
                topVideoId = id;
                top = order;
            }
        }
    }

    // Keep an aligned pair on one decoder clock even when another video covers it.
    QSet<QString> pairedVideo;
    const QVariantList links = m_project.value("avLinks").toList();
    for (const QVariant &entry : links) {
        const QVariantMap link = entry.toMap();
        const QString videoId = link.value("videoClipId").toString();
        const QString audioId = link.value("audioClipId").toString();
        const auto picture = video.constFind(videoId);
        const auto sound = audio.constFind(audioId);
        if (picture != video.cend() && sound != audio.cend() && picture->value("inUs") == sound->value("inUs")
            && picture->value("sourceInUs").toLongLong() == sound->value("sourceInUs").toLongLong()) {
            pairedVideo.insert(videoId);
            audio.remove(audioId);
        }
    }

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
    if (!topVideoId.isEmpty() && !pairedVideo.contains(topVideoId))
        activate(video.value(topVideoId), true, false);
    for (const QVariantMap &clip : std::as_const(audio))
        activate(clip, false, true);

    if (!m_videoPlayer && m_players.contains(topVideoId)) {
        m_videoPlayer = m_players.value(topVideoId);
        m_videoPlayer->setVideoSink(m_sink);
    }
    for (QMediaPlayer *player : std::as_const(m_players))
        synchronizePlayer(*player, seek);

    if (moved)
        emit positionChanged();
}

void MediaPreview::activate(const QVariantMap &clip, bool video, bool audio)
{
    const QString id = clip.value("id").toString();
    QMediaPlayer *player = m_players.value(id);
    const bool newPlayer = !player;
    if (newPlayer) {
        player = new QMediaPlayer(this);
        player->setAudioOutput(new QAudioOutput(player));
        connect(player, &QMediaPlayer::mediaStatusChanged, this, [this, player, id](QMediaPlayer::MediaStatus status) {
            if (status == QMediaPlayer::LoadedMedia && m_players.value(id) == player)
                synchronizePlayer(*player, true);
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
    const int audioTrack = player.property("audio").toBool() ? 0 : -1;
    if (player.activeAudioTrack() != audioTrack)
        player.setActiveAudioTrack(audioTrack);
    if (player.activeVideoTrack() != videoTrack)
        player.setActiveVideoTrack(videoTrack);
    player.audioOutput()->setMuted(audioTrack < 0);

    const qint64 target = (m_positionUs + player.property("sourceOffsetUs").toLongLong()) / 1000;
    const bool atEnd = status == QMediaPlayer::EndOfMedia;
    if (atEnd && !seek && target >= player.duration() - 1)
        return;
    if (seek || (playing() && qAbs(player.position() - target) > 160))
        player.setPosition(target);

    if (playing()) {
        if (player.playbackState() != QMediaPlayer::PlayingState)
            player.play();
    } else if (videoTrack >= 0 || player.playbackState() == QMediaPlayer::PlayingState) {
        player.pause();
    }
}

void MediaPreview::setErrorMessage(const QString &message)
{
    if (message == m_errorMessage)
        return;
    m_errorMessage = message;
    emit errorMessageChanged();
}
