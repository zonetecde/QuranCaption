#include "QtEncodeJob.h"
#include "media/import/StillImage.h"

#include <algorithm>
#include <utility>

void QtEncodeJob::readNext()
{
    ++m_segmentIndex;
    m_silencePump.stop();
    m_decoders.clear();
    m_sourceFrames.clear();
    m_started = false;
    m_advancePending = false;
    if (m_segmentIndex == m_segments.size()) {
        m_inputEnded = true;
        feedVideo();
        feedAudio();
        return;
    }

    m_lastPicturePts = -1;
    m_lastPictureEnd = -1;
    m_pictureEof = false;
    m_picturePaused = false;
    m_picture = {};
    m_rendered = {};
    m_watchdog.start(20000);
    const auto &current = segment();
    QList<qint64> offsets;
    qsizetype shared = -1;
    for (qsizetype i = 0; i < current.audio.size(); ++i) {
        const auto &source = current.audio.at(i);
        offsets.append(source.inUs);
        if (shared < 0 && source.url == current.picture.url && source.inUs == current.picture.inUs)
            shared = i;
    }
    m_mix.begin(current.inUs, current.outUs, offsets);
    if (current.picture.still) {
        m_picture = StillImage::read(current.picture.url.toLocalFile());
        if (m_picture.isNull()) {
            fail(QStringLiteral("editor.export.readError"));
            return;
        }
    } else if (!current.picture.url.isEmpty())
        addDecoder(current.picture, true, shared);
    for (qsizetype i = 0; i < current.audio.size(); ++i) {
        if (i != shared)
            addDecoder(current.audio.at(i), false, i);
    }
    if (m_decoders.empty()) {
        startSection();
        return;
    }
    for (const auto &read : m_decoders)
        read->player.setSource(read->source.url);
}

void QtEncodeJob::addDecoder(const Mp4Source &source, bool picture, qsizetype sound)
{
    auto decoder = std::make_unique<Decoder>();
    decoder->source = source;
    decoder->picture = picture;
    decoder->sound = sound;
    auto *reader = decoder.get();
    const qsizetype index = m_segmentIndex;
    if (picture)
        reader->player.setVideoSink(&reader->video);
    if (sound >= 0)
        reader->player.setAudioBufferOutput(&reader->audio);
    connect(&reader->player, &QMediaPlayer::mediaStatusChanged, this, [this, index, reader](auto status) {
        if (index == m_segmentIndex)
            sourceStatus(*reader, status);
    });
    connect(&reader->player, &QMediaPlayer::errorOccurred, this, [this, index](auto, const QString &detail) {
        if (index == m_segmentIndex)
            fail(QStringLiteral("editor.export.readError"), detail);
    }, Qt::QueuedConnection);
    connect(&reader->video, &QVideoSink::videoFrameChanged, this, [this, index](const QVideoFrame &frame) {
        if (index == m_segmentIndex)
            receivePicture(frame);
    });
    connect(&reader->audio, &QAudioBufferOutput::audioBufferReceived, this,
            [this, index, sound](const QAudioBuffer &buffer) {
        if (index == m_segmentIndex && sound >= 0 && buffer.isValid())
            receiveAudio(sound, buffer);
    });
    m_decoders.push_back(std::move(decoder));
}

void QtEncodeJob::sourceStatus(Decoder &reader, QMediaPlayer::MediaStatus status)
{
    if (m_done || !m_error.isEmpty())
        return;
    if (status == QMediaPlayer::LoadedMedia && !reader.loaded) {
        if ((reader.picture && !reader.player.hasVideo()) || (reader.sound >= 0 && !reader.player.hasAudio())) {
            fail(QStringLiteral("editor.export.readError"));
            return;
        }
        reader.loaded = true;
        if (std::all_of(m_decoders.begin(), m_decoders.end(), [](const auto &read) { return read->loaded; }))
            startSection();
    } else if (status == QMediaPlayer::EndOfMedia) {
        QMetaObject::invokeMethod(this, [this, index = m_segmentIndex, picture = reader.picture, sound = reader.sound] {
            if (index != m_segmentIndex || m_advancePending || !m_error.isEmpty())
                return;
            if (picture)
                m_pictureEof = true;
            if (sound >= 0 && !m_mix.receivedAll(sound))
                receiveAudio(sound, {});
            if (sound >= 0 && !m_mix.receivedAll(sound)) {
                fail(QStringLiteral("editor.export.readError"), QStringLiteral("A source does not cover its export interval."));
                return;
            }
            pumpVideo();
        }, Qt::QueuedConnection);
    }
}

void QtEncodeJob::startSection()
{
    if (!startRecording())
        return;
    m_started = true;
    for (const auto &reader : m_decoders) {
        auto &player = reader->player;
        if (!reader->picture)
            player.setActiveVideoTrack(-1);
        if (reader->sound < 0)
            player.setActiveAudioTrack(-1);
        if (reader->source.inUs >= 500000 && player.isSeekable())
            player.setPosition(reader->source.inUs / 1000 - 500);
        player.play();
    }
    if (m_mix.silent())
        m_silencePump.start();
}
