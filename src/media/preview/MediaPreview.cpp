#include "MediaPreview.h"
#include "composition/CompositionPlanner.h"
#include "ui/project/ProjectStore.h"
#include "subtitles/render/SubtitleRender.h"

#include <algorithm>
#include <cmath>

MediaPreview::MediaPreview(ProjectStore &store, QObject *parent)
    : QObject(parent), m_store(store)
{
    m_tick.setInterval(15);
    m_tick.setTimerType(Qt::PreciseTimer);
    connect(&store, &ProjectStore::projectContentChanged, this, &MediaPreview::projectChanged);
    connect(&m_tick, &QTimer::timeout, this, [this] {
        synchronize(clockPositionUs());
        if (m_positionUs == m_durationUs) {
            m_tick.stop();
            emit playingChanged();
        }
    });
    projectChanged();
}

QUrl MediaPreview::subtitleSource() const
{
    return SubtitleRender::previewSource(m_subtitleTexts);
}

qint64 MediaPreview::clockPositionUs() const
{
    return qMin(m_clockOriginUs + qRound64(m_clock.nsecsElapsed() * m_playbackRate / 1000.0), m_durationUs);
}

void MediaPreview::setPlaybackRate(double rate)
{
    if (!std::isfinite(rate) || rate <= 0 || rate > 4 || rate == m_playbackRate)
        return;
    const auto position = playing() ? clockPositionUs() : m_positionUs;
    m_playbackRate = rate;
    m_clockOriginUs = position;
    m_clock.restart();
    synchronize(position);
    emit playbackRateChanged();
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
    if (project.value("assets") != m_project.value("assets"))
        refreshPlayerSources();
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
    const QStringList subtitleTexts = SubtitleRender::textsAt(m_subtitleClips, positionUs);
    if (subtitleTexts != m_subtitleTexts) {
        m_subtitleTexts = subtitleTexts;
        emit subtitleChanged();
    }
    synchronizePlayers(CompositionPlanner::at(m_project, positionUs), seek);

    if (moved)
        emit positionChanged();
}

void MediaPreview::setErrorMessage(const QString &message)
{
    if (message == m_errorMessage)
        return;
    m_errorMessage = message;
    emit errorMessageChanged();
}
