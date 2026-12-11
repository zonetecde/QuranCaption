#include "MediaAcquisition.h"
#include "SourcePlacement.h"
#include "ui/project/ProjectStore.h"

void MediaAcquisition::acceptFile(const QString &projectId, const QVariantMap &source)
{
    const auto path = source.value("localFile").toString();
    if (busy() || m_store.importing() || m_store.currentProject().value("id") != projectId) {
        QFile::remove(path);
        if (m_store.currentProject().value("id") == projectId)
            m_store.m_session.fail(qtTrId("media.source.busy"));
        return;
    }
    m_projectId = projectId;
    m_source = source;
    m_externalFile = path;
    publish(path);
}

void MediaAcquisition::publish(const QString &path)
{
    if (m_store.importing())
        return fail(qtTrId("media.source.busy"));
    m_importing = true;
    m_progress = -1;
    const auto serial = m_serial;
    const QPointer<MediaAcquisition> guard(this);
    m_store.m_import.start(QUrl::fromLocalFile(path), {}, [guard, serial](QVariantMap &project, const QVariantMap &asset) {
        if (!guard || serial != guard->m_serial)
            return false;
        const auto error = SourcePlacement::finish(project, asset, guard->m_source, guard->m_atUs,
                                                   guard->m_conflicts, guard->m_drop);
        return error.isEmpty() || guard->m_store.m_session.fail(error);
    });
    if (!m_store.importing())
        reset();
    else
        emit changed();
}
