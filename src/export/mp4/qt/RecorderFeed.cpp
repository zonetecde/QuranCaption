#include "QtEncodeJob.h"

#include <QFile>
#include <QFileInfo>
#include <QScopedValueRollback>

bool QtEncodeJob::startRecording()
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

void QtEncodeJob::receiveAudio(qsizetype input, const QAudioBuffer &buffer)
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

void QtEncodeJob::pumpSilence()
{
    if (m_done || m_advancePending || !m_error.isEmpty())
        return;
    if (!m_pendingAudio.isValid() && !m_mix.complete()) {
        const int rate = Mp4AudioMix::format().sampleRate();
        int limit = qMin(1024, qMax(1, int(rate * 0.8 / m_fps)));
        if (!segment().picture.url.isEmpty() && !segment().picture.still && nextFrameUs() < segment().outUs) {
            const double ready = (nextFrameUs() - m_mix.positionUs()) * (rate / 1000000.0);
            limit = qMin(limit, qMax(0, int(ready)));
        }
        m_pendingAudio = m_mix.take(limit);
    }
    feedAudio();
}

void QtEncodeJob::feedVideo()
{
    if (m_done || !m_error.isEmpty())
        return;
    while (!m_videoFrames.isEmpty() && m_videoInput.sendVideoFrame(m_videoFrames.head()))
        m_videoFrames.dequeue();
    if (m_inputEnded && m_videoFrames.isEmpty() && !m_videoEnded)
        m_videoEnded = m_videoInput.sendVideoFrame({});
}

void QtEncodeJob::feedAudio()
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

void QtEncodeJob::recorderStateChanged(QMediaRecorder::RecorderState state)
{
    if (state != QMediaRecorder::StoppedState || m_done)
        return;
    if (m_error.isEmpty() && (!m_videoEnded || !m_audioEnded || QFileInfo(m_output.toLocalFile()).size() == 0))
        m_error = QStringLiteral("editor.export.encodeError");
    complete();
}
