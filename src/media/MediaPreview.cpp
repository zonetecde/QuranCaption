#include "MediaPreview.h"
#include "project/ProjectStore.h"
#include "subtitles/SubtitleRender.h"

#include <QFile>
#include <QFileInfo>
#include <QSaveFile>

#include <QAudioOutput>
#include <QMediaPlayer>
#include <QSet>
#include <QVideoFrame>
#include <QVideoSink>

#include <algorithm>
#include <cmath>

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

QUrl MediaPreview::subtitleSource() const
{
    return SubtitleRender::previewSource(m_subtitleText);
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

void MediaPreview::stepFrames(int count)
{
    if (!count || m_durationUs <= 0)
        return;
    const auto canvas = m_project.value("canvas").toMap();
    const qint64 fpsNum = canvas.value("fpsNum").toLongLong();
    const qint64 fpsDen = canvas.value("fpsDen").toLongLong();
    if (fpsNum <= 0 || fpsDen <= 0)
        return;

    const long double frameUs = 1000000.0L * fpsDen / fpsNum;
    const long double position = m_positionUs / frameUs;
    const long double nearest = std::round(position);
    const long double frame = std::abs(position - nearest) * frameUs <= 0.5L ? nearest
        : (count > 0 ? std::floor(position) : std::ceil(position));
    const auto target = std::clamp((frame + count) * frameUs, 0.0L, static_cast<long double>(m_durationUs));
    const bool wasPlaying = playing();
    m_tick.stop();
    seek(std::llround(target));
    if (wasPlaying)
        emit playingChanged();
}

QVariant MediaPreview::captureFrame() const
{
    const auto canvas = m_project.value("canvas").toMap();
    const QSize size(canvas.value("width").toInt(), canvas.value("height").toInt());
    if (size.isEmpty() || size.width() > 4096 || size.height() > 4096)
        return {};

    const QImage picture = m_sink ? m_sink->videoFrame().toImage() : QImage{};
    if (m_videoPlayer && picture.isNull())
        return {};
    QImage frame(size, QImage::Format_RGB32);
    if (frame.isNull())
        return {};
    const QColor background(canvas.value("background", "#090b0d").toString());
    SubtitleRender::composeFrame(frame, picture, background, m_subtitleText);
    return QVariant::fromValue(frame);
}

QString MediaPreview::saveFrame(const QImage &image, const QUrl &destination) const
{
    const QString path = destination.toLocalFile();
    if (!image.isNull() && destination.isLocalFile() && QFileInfo(path).suffix().compare("png", Qt::CaseInsensitive) == 0) {
        QSaveFile file(path);
        if (file.open(QIODevice::WriteOnly) && image.save(&file, "PNG") && file.commit())
            return {};
    } else if (!image.isNull() && destination.scheme() == "content") {
        QFile file(destination.toString(QUrl::FullyEncoded));
        if (file.open(QIODevice::WriteOnly | QIODevice::Truncate)) {
            const bool saved = image.save(&file, "PNG") && file.flush();
            file.close();
            if (saved && file.error() == QFileDevice::NoError)
                return {};
        }
    }
    return qtTrId("editor.monitor.frameSaveError");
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
    m_subtitleClips = SubtitleRender::clipsInTrackOrder(project.value("tracks").toList(), clips);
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
    QSet<QString> disabledTracks;
    for (qsizetype i = 0; i < tracks.size(); ++i) {
        const QVariantMap track = tracks[i].toMap();
        if (!track.value("outputEnabled", true).toBool())
            disabledTracks.insert(track.value("id").toString());
        if (track.value("kind").toString() == "video")
            videoOrder.insert(track.value("id").toString(), i);
    }

    QHash<QString, QVariantMap> video;
    QHash<QString, QVariantMap> audio;
    QString topVideoId;
    qsizetype top = -1;
    QVariantList clips = m_project.value("clips").toList();
    if (!disabledTracks.isEmpty()) {
        clips.removeIf([&disabledTracks](const QVariant &entry) {
            return disabledTracks.contains(entry.toMap().value("trackId").toString());
        });
    }
    const QString subtitleText = SubtitleRender::textAt(m_subtitleClips, positionUs);
    if (subtitleText != m_subtitleText) {
        m_subtitleText = subtitleText;
        emit subtitleChanged();
    }
    for (const QVariant &entry : clips) {
        const QVariantMap clip = entry.toMap();
        if (!clip.contains("assetId") || positionUs < clip.value("inUs").toLongLong()
            || positionUs >= clip.value("outUs").toLongLong())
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
    if (seek || (playing() && qAbs(player.position() - target) > 160)) {
        // Qt seeks in milliseconds and can return the previous frame at an exact boundary.
        const bool pausedPicture = seek && !playing() && videoTrack >= 0 && target > 0;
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

void MediaPreview::setErrorMessage(const QString &message)
{
    if (message == m_errorMessage)
        return;
    m_errorMessage = message;
    emit errorMessageChanged();
}
