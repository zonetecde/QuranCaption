#include "QtEncodeJob.h"

#include <QDebug>
#include <QMediaFormat>
#include <QThread>
#include <QVideoFrameFormat>

#include <algorithm>
#include <cmath>
#include <utility>

namespace {

constexpr qint64 pendingVideoBytes = 64 * 1024 * 1024;

/** Describes the raster passed to Qt's MP4 encoder. */
QVideoFrameFormat videoFormat(const QSize &canvas, double fps)
{
    QVideoFrameFormat format(canvas, QVideoFrameFormat::Format_BGRA8888);
    format.setFrameRate(fps);
    return format;
}

}

QtEncodeJob::QtEncodeJob(const QUrl &output, QList<Mp4Segment> segments, QVariantList clips, const QSize &canvas,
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
    connect(&m_recorder, &QMediaRecorder::recorderStateChanged, this, &QtEncodeJob::recorderStateChanged,
            Qt::QueuedConnection);
    connect(&m_recorder, &QMediaRecorder::durationChanged, this, [this](qint64 durationMs) {
        if (m_error.isEmpty() && !m_done) {
            m_watchdog.start(20000);
            m_onProgress(qMin(0.99, double(durationMs) * 1000 / m_durationUs));
        }
    });
    connect(&m_videoInput, &QVideoFrameInput::readyToSendVideoFrame, this, &QtEncodeJob::pumpVideo);
    connect(&m_audioInput, &QAudioBufferInput::readyToSendAudioBuffer, this, &QtEncodeJob::feedAudio);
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
    connect(&m_silencePump, &QTimer::timeout, this, &QtEncodeJob::pumpSilence);
    m_cancelPoll.setInterval(50);
    connect(&m_cancelPoll, &QTimer::timeout, this, [this] {
        if (QThread::currentThread()->isInterruptionRequested())
            fail(QStringLiteral("editor.export.cancelled"));
    });
}

QString QtEncodeJob::encode()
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

void QtEncodeJob::finishSectionWhenReady()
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

void QtEncodeJob::fail(const QString &error, const QString &detail)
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

void QtEncodeJob::complete()
{
    m_done = true;
    m_events.quit();
}
