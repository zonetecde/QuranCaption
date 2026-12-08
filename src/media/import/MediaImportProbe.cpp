#include "MediaImportJob.h"

#include "MediaProbe.h"
#include "project/session/EditSession.h"

#include <QFile>
#include <QMediaPlayer>
#include <QTimer>

void MediaImportJob::probeMedia(const QString &projectId, const QString &destination, QVariantMap asset)
{
    auto *probe = new QMediaPlayer(this);

    /** Publishes the asset after probing, or removes the unpublished copy on failure. */
    const auto finish = [this, probe, projectId, destination, asset](bool loaded) {
        if (!m_running || probe->property("finished").toBool())
            return;
        probe->setProperty("finished", true);
        const bool sameProject = this->projectId() == projectId;
        const auto streams = primaryMediaStreams(*probe, loaded);
        bool saved = false;
        if (sameProject && !streams.isEmpty()) {
            // Rebase the new asset on the latest revision of the same project.
            QVariantMap project = m_session.currentProject();
            auto assets = project.value("assets").toList();
            QVariantMap probedAsset = asset;
            probedAsset["streams"] = streams;
            assets.append(probedAsset);
            project["assets"] = assets;
            saved = m_session.commitEdit(project);
        } else if (sameProject) {
            m_session.fail(qtTrId("editor.mediaBin.invalidMedia"));
        }
        probe->setSource({});
        probe->deleteLater();
        if (!saved)
            QFile::remove(destination);
        m_unpublishedFile.clear();
        m_running = false;
        emit runningChanged();
    };

    connect(probe, &QMediaPlayer::mediaStatusChanged, probe, [finish](QMediaPlayer::MediaStatus status) {
        if (status == QMediaPlayer::LoadedMedia || status == QMediaPlayer::InvalidMedia)
            finish(status == QMediaPlayer::LoadedMedia);
    });
    connect(probe, &QMediaPlayer::errorOccurred, probe, [finish] { finish(false); });
    connect(&m_session, &EditSession::currentProjectChanged, probe, [this, projectId, finish] {
        if (this->projectId() != projectId)
            finish(false);
    });
    QTimer::singleShot(15000, probe, [finish] { finish(false); });
    probe->setSource(QUrl::fromLocalFile(destination));
}
