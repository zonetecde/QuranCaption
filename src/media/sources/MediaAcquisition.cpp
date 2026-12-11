#include "MediaAcquisition.h"
#include "MediaFilters.h"
#include "SourcePlacement.h"
#include "project/document/TimelineTypes.h"
#include "subtitles/edit/AlignmentProposal.h"
#include "ui/project/ProjectStore.h"
#include "visual/HlsDownload.h"
#include <QNetworkReply>

MediaAcquisition::MediaAcquisition(ProjectStore &store, QObject *parent) : QObject(parent), m_store(store)
{
    connect(&store, &ProjectStore::currentProjectChanged, this, [this] {
        if (busy() && m_store.currentProject().value("id") != m_projectId)
            cancel();
    });
    connect(&store, &ProjectStore::importingChanged, this, [this] {
        if (m_importing && !m_store.importing())
            reset();
    });
}

MediaAcquisition::~MediaAcquisition()
{
    if (!m_externalFile.isEmpty())
        QFile::remove(m_externalFile);
}

bool MediaAcquisition::setFilter(const QString &key, const QVariant &value)
{
    auto project = m_store.currentProject();
    if (project.isEmpty())
        return false;
    if (key == "reset") {
        project.remove("mediaFilters");
        return m_store.m_session.commitEdit(std::move(project));
    }
    if (!MediaFilters::accepts(key, value))
        return false;
    auto filters = project.value("mediaFilters").toMap();
    filters[key] = value;
    project["mediaFilters"] = filters;
    return m_store.m_session.commitEdit(std::move(project));
}

void MediaAcquisition::acquire(const QVariantMap &source, qint64 atUs)
{
    start(source, atUs, {});
}

QVariantMap MediaAcquisition::previewDrop(const QVariantMap &source, qint64 atUs, const QString &trackId,
                                          const QString &newTrack) const
{
    return busy() || m_store.importing() ? QVariantMap{} :
        SourcePlacement::previewDrop(m_store.currentProject(), source, atUs, trackId, newTrack);
}

void MediaAcquisition::acquireForDrop(const QVariantMap &source, qint64 atUs, const QString &trackId, const QString &newTrack)
{
    start(source, atUs, {m_store.currentProject(), trackId, newTrack});
}

void MediaAcquisition::start(const QVariantMap &source, qint64 atUs, const SourcePlacement::Drop &drop)
{
    if (busy() || m_store.importing()) {
        m_store.m_session.fail(qtTrId("media.source.busy"));
        return;
    }
    const auto project = m_store.currentProject();
    if (project.isEmpty())
        return;
    if (atUs < -1 || atUs > ProjectData::maxJsonInteger
        || (atUs < 0 && !source.value("cues").toList().isEmpty())
        || (!drop.project.isEmpty() && previewDrop(source, atUs, drop.trackId, drop.newTrack).isEmpty()))
        return fail(qtTrId("editor.timeline.error"));
    m_projectId = project.value("id").toString();
    m_source = source;
    m_atUs = atUs;
    m_drop = drop;
    const auto cues = source.value("cues").toList();
    if (!cues.isEmpty()) {
        QString error;
        auto proposal = AlignmentProposal::prepare(project, SourcePlacement::cuesAt(source, atUs), error);
        if (!error.isEmpty())
            return fail(error);
        m_conflicts = proposal.conflicts.values();
        m_review = {{"count", cues.size()}, {"conflicts", m_conflicts.size()}, {"atUs", atUs},
                    {"first", m_store.subtitleText(proposal.clips.first().toMap().value("content").toMap())},
                    {"last", m_store.subtitleText(proposal.clips.last().toMap().value("content").toMap())}};
        emit changed();
        return;
    }
    download();
}

void MediaAcquisition::confirm()
{
    if (m_review.isEmpty())
        return;
    m_review.clear();
    download();
}

void MediaAcquisition::cancel()
{
    ++m_serial;
    if (m_importing && m_store.importing()) {
        m_source.clear();
        emit changed();
        return; // The copy worker releases the staged file before runningChanged resets this job.
    }
    if (m_reply) {
        auto reply = m_reply;
        m_reply.clear();
        reply->abort();
    }
    if (m_hls)
        m_hls->cancel();
    reset();
}

void MediaAcquisition::fail(const QString &message)
{
    m_store.m_session.fail(message);
    reset();
}

void MediaAcquisition::reset()
{
    m_importing = false;
    m_output.close();
    m_directory.reset();
    if (!m_externalFile.isEmpty())
        QFile::remove(m_externalFile);
    m_externalFile.clear();
    m_projectId.clear();
    m_source.clear();
    m_review.clear();
    m_conflicts.clear();
    m_drop = {};
    m_progress = -1;
    m_atUs = -1;
    emit changed();
}
