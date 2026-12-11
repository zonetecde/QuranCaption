#include "QtEncodeJob.h"
#include "subtitles/render/SubtitleRender.h"

#include <QScopedValueRollback>

namespace {
constexpr qsizetype pendingSourceFrames = 4;
}

void QtEncodeJob::receivePicture(const QVideoFrame &frame)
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

void QtEncodeJob::pumpVideo()
{
    if (m_pumpingVideo || m_done || !m_error.isEmpty())
        return;
    QScopedValueRollback<bool> pumping(m_pumpingVideo, true);
    feedVideo();
    if (!m_started || m_advancePending)
        return;

    if (segment().picture.url.isEmpty() || segment().picture.still) {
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

bool QtEncodeJob::renderBefore(qint64 limitUs)
{
    for (qint64 pts = nextFrameUs(); pts < segment().outUs && pts < limitUs; pts = nextFrameUs()) {
        if (m_videoFrames.size() >= m_frameLimit)
            return false;
        const auto captions = SubtitleRender::textsAt(m_clips, pts);
        if (m_rendered.isNull() || captions != m_renderedCaptions) {
            m_rendered = QImage(m_canvas, QImage::Format_ARGB32);
            if (m_rendered.isNull()) {
                fail(QStringLiteral("editor.export.encodeError"));
                return false;
            }
            SubtitleRender::composeFrame(m_rendered, m_picture, m_background, captions);
            m_renderedCaptions = captions;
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
