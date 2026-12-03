#include "Mp4Encoder.h"
#include "Mp4AudioMix.h"
#include "subtitles/SubtitleRender.h"

#ifdef Q_OS_WIN
#include "Mp4OfflineExport.h"
#endif

#include <QAudioBufferInput>
#include <QAudioBufferOutput>
#include <QDebug>
#include <QEventLoop>
#include <QFile>
#include <QFileInfo>
#include <QImage>
#include <QMediaCaptureSession>
#include <QMediaFormat>
#include <QMediaPlayer>
#include <QMediaRecorder>
#include <QQueue>
#include <QScopedValueRollback>
#include <QThread>
#include <QTimer>
#include <QVideoFrame>
#include <QVideoFrameInput>
#include <QVideoSink>

#include <algorithm>
#include <cmath>
#include <functional>
#include <memory>
#include <utility>
#include <vector>

namespace {

constexpr qint64 pendingVideoBytes = 64 * 1024 * 1024;
constexpr qsizetype pendingSourceFrames = 4;

/** Describes the raster passed to Qt's MP4 encoder. */
QVideoFrameFormat videoFormat(const QSize &canvas, double fps)
{
    QVideoFrameFormat format(canvas, QVideoFrameFormat::Format_BGRA8888);
    format.setFrameRate(fps);
    return format;
}

struct Decoder {
    QVideoSink video;
    QAudioBufferOutput audio{Mp4AudioMix::format()};
    QMediaPlayer player;
    Mp4Source source;
    qsizetype sound = -1;
    bool picture = false;
    bool loaded = false;
};

/** Owns one recording session while the active source set changes at cuts. */
class EncodeJob final : public QObject
{
public:
    /** Configures the muxer and its backpressure signals before opening sources. */
    EncodeJob(const QUrl &output, QList<Mp4Segment> segments, QVariantList clips, const QSize &canvas,
              double fps, const QColor &background, std::function<void(double)> onProgress)
        : m_output(output), m_videoInput(videoFormat(canvas, fps)), m_audioInput(Mp4AudioMix::format()),
          m_segments(std::move(segments)), m_clips(std::move(clips)), m_canvas(canvas), m_fps(fps),
          m_durationUs(m_segments.constLast().outUs), m_background(background), m_onProgress(std::move(onProgress))
    {
        m_capture.setVideoFrameInput(&m_videoInput);
        m_capture.setAudioBufferInput(&m_audioInput);
        m_capture.setRecorder(&m_recorder);
        m_recorder.setAutoStop(true);
        m_recorder.setVideoResolution(m_canvas);
        m_recorder.setVideoFrameRate(m_fps);
        m_recorder.setAudioSampleRate(Mp4AudioMix::format().sampleRate());
        m_recorder.setAudioChannelCount(Mp4AudioMix::format().channelCount());
        m_recorder.setQuality(QMediaRecorder::NormalQuality);

        connect(&m_recorder, &QMediaRecorder::errorOccurred, this,
                [this](QMediaRecorder::Error, const QString &detail) {
            fail(QStringLiteral("editor.export.encodeError"), detail);
        }, Qt::QueuedConnection);
        connect(&m_recorder, &QMediaRecorder::recorderStateChanged, this, &EncodeJob::recorderStateChanged,
                Qt::QueuedConnection);
        connect(&m_recorder, &QMediaRecorder::durationChanged, this, [this](qint64 durationMs) {
            if (m_error.isEmpty() && !m_done) {
                m_watchdog.start(20000);
                m_onProgress(qMin(0.99, double(durationMs) * 1000 / m_durationUs));
            }
        });
        connect(&m_videoInput, &QVideoFrameInput::readyToSendVideoFrame, this, &EncodeJob::pumpVideo);
        connect(&m_audioInput, &QAudioBufferInput::readyToSendAudioBuffer, this, &EncodeJob::feedAudio);
        m_watchdog.setSingleShot(true);
        connect(&m_watchdog, &QTimer::timeout, this, [this] {
            if (m_error.isEmpty()) {
                fail(QStringLiteral("editor.export.timeout"));
            } else {
                m_done = true;
                m_events.quit();
            }
        });
        m_silencePump.setInterval(5);
        m_silencePump.setTimerType(Qt::PreciseTimer);
        connect(&m_silencePump, &QTimer::timeout, this, &EncodeJob::pumpSilence);
        m_cancelPoll.setInterval(50);
        connect(&m_cancelPoll, &QTimer::timeout, this, [this] {
            if (QThread::currentThread()->isInterruptionRequested())
                fail(QStringLiteral("editor.export.cancelled"));
        });
    }

    /** Runs the asynchronous backend until the MP4 has been finalized or rejected. */
    QString encode()
    {
        if (m_durationUs <= 0 || !std::isfinite(m_fps) || m_fps <= 0 || m_canvas.isEmpty()
            || m_canvas.width() > 4096 || m_canvas.height() > 4096 || (m_canvas.width() % 2) || (m_canvas.height() % 2))
            return QStringLiteral("editor.export.encodeError");

        QMediaFormat output(QMediaFormat::MPEG4);
        output.setAudioCodec(QMediaFormat::AudioCodec::AAC);
        output.setVideoCodec(QMediaFormat::VideoCodec::H264);
        if (!output.isSupported(QMediaFormat::Encode))
            return QStringLiteral("editor.export.unsupportedCodec");
        m_recorder.setMediaFormat(output);
        const auto frameBytes = qint64(m_canvas.width()) * m_canvas.height() * 4;
        m_frameLimit = std::clamp(pendingVideoBytes / frameBytes, qint64(1), qint64(16));
        m_cancelPoll.start();
        readNext();
        if (!m_done)
            m_events.exec();
        return m_error;
    }

private:
    /** Returns the current section of the project timeline. */
    const Mp4Segment &segment() const { return m_segments.at(m_segmentIndex); }

    /** Opens the output device once without truncating an existing file. */
    bool startRecording()
    {
        if (m_recordingRequested)
            return true;
        QFile reservation(m_output.toLocalFile());
        if (!reservation.open(QIODevice::WriteOnly | QIODevice::NewOnly)) {
            fail(QStringLiteral("editor.export.encodeError"), reservation.errorString());
            return false;
        }
        reservation.close();
        m_recordingRequested = true;
        // The backend owns the file handle even if asynchronous finalization outlasts this job.
        m_recorder.setOutputLocation(m_output);
        m_recorder.record();
        return true;
    }

    /** Prepares the next section and emits input EOS only after the final section. */
    void readNext()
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
        if (!current.picture.url.isEmpty())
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

    /** Connects a decoder only to the project streams it supplies. */
    void addDecoder(const Mp4Source &source, bool picture, qsizetype sound)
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

    /** Starts the section after all readers have loaded, and validates individual EOF. */
    void sourceStatus(Decoder &reader, QMediaPlayer::MediaStatus status)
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

    /** Enables only the needed streams and seeks before the exact sample boundary. */
    void startSection()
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

    /** Returns the next output timestamp on the frame grid. */
    qint64 nextFrameUs() const { return qRound64(m_frameCount * 1000000.0 / m_fps); }

    /** Retains decoded picture changes until the rasterizer can reach their timestamps. */
    void receivePicture(const QVideoFrame &frame)
    {
        if (!frame.isValid() || !m_started || m_advancePending || !m_error.isEmpty() || m_done
            || nextFrameUs() >= segment().outUs || frame.startTime() < 0)
            return;
        if (m_sourceFrames.size() >= pendingSourceFrames) {
            fail(QStringLiteral("editor.export.encodeError"), QStringLiteral("Video decoder queue is full."));
            return;
        }
        m_sourceFrames.enqueue(frame);
        pumpVideo();
    }

    /** Drains output, then resumes the rasterizer without replacing a picture that still has frames due. */
    void pumpVideo()
    {
        if (m_pumpingVideo || m_done || !m_error.isEmpty())
            return;
        QScopedValueRollback<bool> pumping(m_pumpingVideo, true);
        feedVideo();
        if (!m_started || m_advancePending)
            return;

        if (segment().picture.url.isEmpty()) {
            renderBefore(m_mix.positionUs() + 1);
        } else {
            const qint64 offset = segment().inUs - segment().picture.inUs;
            while (!m_sourceFrames.isEmpty() && nextFrameUs() < segment().outUs) {
                const auto &next = m_sourceFrames.head();
                const qint64 pts = next.startTime() + offset;
                if (!m_picture.isNull() && pts <= m_lastPicturePts) {
                    m_sourceFrames.dequeue();
                    continue;
                }

                // Qt may round a frame boundary down by one microsecond.
                if (!renderBefore(pts - 1)) {
                    if (m_error.isEmpty() && !m_pictureEof && !m_picturePaused
                        && m_sourceFrames.size() >= pendingSourceFrames / 2) {
                        m_picturePaused = true;
                        m_decoders.front()->player.pause();
                    }
                    return;
                }
                if (nextFrameUs() >= segment().outUs)
                    break;

                const QVideoFrame frame = m_sourceFrames.dequeue();
                m_picture = frame.toImage();
                if (m_picture.isNull()) {
                    fail(QStringLiteral("editor.export.readError"),
                         QStringLiteral("A decoded video frame could not be read in system memory."));
                    return;
                }
                m_lastPicturePts = pts;
                m_lastPictureEnd = frame.endTime() + offset;
                m_rendered = {};
            }
            if (m_pictureEof && nextFrameUs() < segment().outUs) {
                if (m_picture.isNull()
                    || (renderBefore(m_lastPictureEnd + 1) && nextFrameUs() < segment().outUs)) {
                    fail(QStringLiteral("editor.export.readError"), QStringLiteral("A source does not cover its export interval."));
                    return;
                }
            } else if (!m_picture.isNull()) {
                renderBefore(m_lastPicturePts + 2);
            }
            if (m_picturePaused && !m_pictureEof && nextFrameUs() < segment().outUs) {
                m_picturePaused = false;
                m_decoders.front()->player.play();
            }
        }
        finishSectionWhenReady();
    }

    /** Rasterizes due frames until the output queue runs out of space. */
    bool renderBefore(qint64 limitUs)
    {
        for (qint64 pts = nextFrameUs(); pts < segment().outUs && pts < limitUs; pts = nextFrameUs()) {
            if (m_videoFrames.size() >= m_frameLimit)
                return false;
            const QString text = SubtitleRender::textAt(m_clips, pts);
            if (m_rendered.isNull() || text != m_renderedText) {
                m_rendered = QImage(m_canvas, QImage::Format_ARGB32);
                if (m_rendered.isNull()) {
                    fail(QStringLiteral("editor.export.encodeError"));
                    return false;
                }
                SubtitleRender::composeFrame(m_rendered, m_picture, m_background, text);
                m_renderedText = text;
            }
            QVideoFrame frame(m_rendered);
            frame.setStartTime(pts);
            ++m_frameCount;
            frame.setEndTime(qMin(m_durationUs, nextFrameUs()));
            m_videoFrames.enqueue(frame);
            feedVideo();
        }
        return true;
    }

    /** Accepts a decoder's PCM and drains aligned mixed blocks. */
    void receiveAudio(qsizetype input, const QAudioBuffer &buffer)
    {
        if (!m_started || m_advancePending || !m_error.isEmpty() || m_done)
            return;
        QString detail;
        if (!m_mix.append(input, buffer, detail)) {
            fail(QStringLiteral("editor.export.readError"), detail);
            return;
        }
        feedAudio();
    }

    /** Generates solid frames and silent audio without running ahead of a real picture. */
    void pumpSilence()
    {
        if (m_done || m_advancePending || !m_error.isEmpty())
            return;
        if (!m_pendingAudio.isValid() && !m_mix.complete()) {
            const int rate = Mp4AudioMix::format().sampleRate();
            int limit = qMin(1024, qMax(1, int(rate * 0.8 / m_fps)));
            if (!segment().picture.url.isEmpty() && nextFrameUs() < segment().outUs) {
                const double ready = (nextFrameUs() - m_mix.positionUs()) * (rate / 1000000.0);
                limit = qMin(limit, qMax(0, int(ready)));
            }
            m_pendingAudio = m_mix.take(limit);
        }
        feedAudio();
    }

    /** Forwards pending frames and signals video EOS after the queue drains. */
    void feedVideo()
    {
        if (m_done || !m_error.isEmpty())
            return;
        while (!m_videoFrames.isEmpty() && m_videoInput.sendVideoFrame(m_videoFrames.head()))
            m_videoFrames.dequeue();
        if (m_inputEnded && m_videoFrames.isEmpty() && !m_videoEnded)
            m_videoEnded = m_videoInput.sendVideoFrame({});
    }

    /** Sends mixed PCM with at most one waiting block on the output side. */
    void feedAudio()
    {
        if (m_done || !m_error.isEmpty() || m_feedingAudio)
            return;
        QScopedValueRollback<bool> feeding(m_feedingAudio, true);
        for (;;) {
            if (!m_pendingAudio.isValid() && m_started && !m_mix.silent())
                m_pendingAudio = m_mix.take(1024);
            if (!m_pendingAudio.isValid() || !m_audioInput.sendAudioBuffer(m_pendingAudio))
                break;
            m_pendingAudio = {};
        }
        pumpVideo();
        if (m_inputEnded && !m_pendingAudio.isValid() && !m_audioEnded)
            m_audioEnded = m_audioInput.sendAudioBuffer({});
    }

    /** Replaces readers after both clocks cover the section and their signals return. */
    void finishSectionWhenReady()
    {
        if (!m_started || m_advancePending || m_done || !m_error.isEmpty() || !m_mix.complete()
            || nextFrameUs() < segment().outUs)
            return;
        m_advancePending = true;
        QMetaObject::invokeMethod(this, [this] {
            if (!m_done && m_error.isEmpty())
                readNext();
        }, Qt::QueuedConnection);
    }

    /** Waits for the stopped notification before releasing the file device. */
    void recorderStateChanged(QMediaRecorder::RecorderState state)
    {
        if (state != QMediaRecorder::StoppedState || m_done)
            return;
        if (m_error.isEmpty() && (!m_videoEnded || !m_audioEnded || QFileInfo(m_output.toLocalFile()).size() == 0))
            m_error = QStringLiteral("editor.export.encodeError");
        complete();
    }

    /** Stops producers and lets the recorder close the private candidate. */
    void fail(const QString &error, const QString &detail = {})
    {
        if (m_done || !m_error.isEmpty())
            return;
        if (!detail.isEmpty())
            qWarning() << "MP4 export:" << detail;
        m_error = error;
        m_silencePump.stop();
        for (const auto &reader : m_decoders)
            reader->player.stop();
        m_videoFrames.clear();
        m_sourceFrames.clear();
        if (m_recorder.recorderState() == QMediaRecorder::StoppedState) {
            complete();
        } else {
            m_watchdog.start(5000);
            m_recorder.stop();
        }
    }

    /** Ends processing after the output device is no longer used by the muxer. */
    void complete()
    {
        m_done = true;
        m_events.quit();
    }

    const QUrl m_output;
    QVideoFrameInput m_videoInput;
    QAudioBufferInput m_audioInput;
    QMediaRecorder m_recorder;
    QMediaCaptureSession m_capture;
    QEventLoop m_events;
    QTimer m_watchdog;
    QTimer m_cancelPoll;
    QTimer m_silencePump;
    QString m_error;
    QImage m_picture;
    QImage m_rendered;
    QString m_renderedText;
    QQueue<QVideoFrame> m_videoFrames;
    QQueue<QVideoFrame> m_sourceFrames;
    QAudioBuffer m_pendingAudio;
    Mp4AudioMix m_mix;
    std::vector<std::unique_ptr<Decoder>> m_decoders;
    const QList<Mp4Segment> m_segments;
    const QVariantList m_clips;
    const QSize m_canvas;
    const double m_fps;
    const qint64 m_durationUs;
    const QColor m_background;
    const std::function<void(double)> m_onProgress;
    qsizetype m_segmentIndex = -1;
    qint64 m_frameCount = 0;
    qint64 m_frameLimit = 0;
    qint64 m_lastPicturePts = -1;
    qint64 m_lastPictureEnd = -1;
    bool m_pictureEof = false;
    bool m_picturePaused = false;
    bool m_pumpingVideo = false;
    bool m_recordingRequested = false;
    bool m_started = false;
    bool m_advancePending = false;
    bool m_feedingAudio = false;
    bool m_inputEnded = false;
    bool m_videoEnded = false;
    bool m_audioEnded = false;
    bool m_done = false;
};

}

Mp4Encoder::Mp4Encoder(QObject *parent) : QObject(parent)
{
}

Mp4Encoder::~Mp4Encoder()
{
    if (m_thread) {
        m_thread->requestInterruption();
        m_thread->wait();
    }
}

void Mp4Encoder::start(const QList<Mp4Segment> &segments, const QUrl &temporaryOutput, const QVariantList &clips,
                       const QSize &canvas, double fps, const QColor &background)
{
    if (m_thread)
        return;
    if (segments.isEmpty()) {
        emit finished(QStringLiteral("editor.export.readError"));
        return;
    }

    const auto result = std::make_shared<QString>();
    m_thread = QThread::create([this, result, segments, temporaryOutput, clips, canvas, fps, background] {
        /** Posts worker progress back to the editor thread. */
        const auto reportProgress = [this](double progress) {
            QMetaObject::invokeMethod(this, [this, progress] {
                if (!m_cancelled)
                    emit progressChanged(progress);
            }, Qt::QueuedConnection);
        };
#ifdef Q_OS_WIN
        if (encodeOfflineMp4(segments, temporaryOutput, clips, canvas, fps, background, reportProgress)
            || QThread::currentThread()->isInterruptionRequested())
            return;
        reportProgress(0);
#endif
        EncodeJob job(temporaryOutput, segments, clips, canvas, fps, background, reportProgress);
        *result = job.encode();
    });
    m_thread->setParent(this);
    connect(m_thread, &QThread::finished, this, [this, result] {
        const QString error = m_cancelled ? QStringLiteral("editor.export.cancelled") : *result;
        if (error.isEmpty())
            emit progressChanged(1);
        emit finished(error);
    });
    m_thread->start();
}

void Mp4Encoder::cancel()
{
    if (m_thread) {
        m_cancelled = true;
        m_thread->requestInterruption();
    }
}
