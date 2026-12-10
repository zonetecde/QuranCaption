#pragma once

#include "composition/CompositionPlan.h"
#include "export/audio/Mp4AudioMix.h"

#include <QAudioBufferInput>
#include <QAudioBufferOutput>
#include <QEventLoop>
#include <QImage>
#include <QMediaCaptureSession>
#include <QMediaPlayer>
#include <QMediaRecorder>
#include <QObject>
#include <QQueue>
#include <QStringList>
#include <QTimer>
#include <QVideoFrame>
#include <QVideoFrameInput>
#include <QVideoSink>

#include <functional>
#include <memory>
#include <vector>

/** Owns one recording session while the active source set changes at cuts. */
class QtEncodeJob final : public QObject
{
    struct Decoder {
        QVideoSink video;
        QAudioBufferOutput audio{Mp4AudioMix::format()};
        QMediaPlayer player;
        Mp4Source source;
        qsizetype sound = -1;
        bool picture = false;
        bool loaded = false;
    };

public:
    /** Configures the muxer and its backpressure signals before opening sources. */
    QtEncodeJob(const QUrl &output, QList<Mp4Segment> segments, QVariantList clips, const QSize &canvas,
              double fps, const QColor &background, std::function<void(double)> onProgress);
    /** Runs the asynchronous backend until the MP4 has been finalized or rejected. */
    QString encode();
private:
    /** Returns the current section of the project timeline. */
    const Mp4Segment &segment() const { return m_segments.at(m_segmentIndex); }
    /** Opens the output device once without truncating an existing file. */
    bool startRecording();
    /** Prepares the next section and emits input EOS only after the final section. */
    void readNext();
    /** Connects a decoder only to the project streams it supplies. */
    void addDecoder(const Mp4Source &source, bool picture, qsizetype sound);
    /** Starts the section after all readers have loaded, and validates individual EOF. */
    void sourceStatus(Decoder &reader, QMediaPlayer::MediaStatus status);
    /** Enables only the needed streams and seeks before the exact sample boundary. */
    void startSection();
    /** Returns the next output timestamp on the frame grid. */
    qint64 nextFrameUs() const { return qRound64(m_frameCount * 1000000.0 / m_fps); }
    /** Retains decoded picture changes until the rasterizer can reach their timestamps. */
    void receivePicture(const QVideoFrame &frame);
    /** Drains output, then resumes the rasterizer without replacing a picture that still has frames due. */
    void pumpVideo();
    /** Rasterizes due frames until the output queue runs out of space. */
    bool renderBefore(qint64 limitUs);
    /** Accepts a decoder's PCM and drains aligned mixed blocks. */
    void receiveAudio(qsizetype input, const QAudioBuffer &buffer);
    /** Generates solid frames and silent audio without running ahead of a real picture. */
    void pumpSilence();
    /** Forwards pending frames and signals video EOS after the queue drains. */
    void feedVideo();
    /** Sends mixed PCM with at most one waiting block on the output side. */
    void feedAudio();
    /** Replaces readers after both clocks cover the section and their signals return. */
    void finishSectionWhenReady();
    /** Waits for the stopped notification before releasing the file device. */
    void recorderStateChanged(QMediaRecorder::RecorderState state);
    /** Stops producers and lets the recorder close the private candidate. */
    void fail(const QString &error, const QString &detail = {});
    /** Ends processing after the output device is no longer used by the muxer. */
    void complete();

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
    QStringList m_renderedCaptions;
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
