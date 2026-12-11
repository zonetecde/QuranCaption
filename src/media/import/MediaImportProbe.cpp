#include "MediaImportJob.h"

#include "MediaProbe.h"
#include "StillImage.h"
#include "project/session/EditSession.h"

#include <QFile>
#include <QMediaPlayer>
#include <QSize>
#include <QTimer>

void MediaImportJob::probeMedia(const QString &projectId, const QString &destination, QVariantMap asset, const QSize &stillSize)
{
    if (!stillSize.isEmpty()) asset["stillImage"] = true;
    /** Publishes both timed streams and photographs through the same project transaction. */
    const auto publish = [this, projectId, destination, asset](const QVariantList &streams) {
        const bool sameProject = this->projectId() == projectId;
        bool saved = false;
        if (sameProject && !streams.isEmpty()) {
            // Rebase the new asset on the latest revision of the same project.
            QVariantMap project = m_session.currentProject();
            auto assets = project.value("assets").toList();
            QVariantMap probedAsset = asset;
            probedAsset["streams"] = streams;
            assets.append(probedAsset);
            project["assets"] = assets;
            saved = (!m_publish || m_publish(project, probedAsset)) && m_session.commitEdit(project);
        } else if (sameProject) {
            m_session.fail(qtTrId("editor.mediaBin.invalidMedia"));
        }
        if (!saved)
            QFile::remove(destination);
        m_unpublishedFile.clear();
        m_running = false;
        emit runningChanged();
    };
    if (!stillSize.isEmpty()) {
        const QVariantMap canvas{{"width", stillSize.width()}, {"height", stillSize.height()}};
        publish({QVariantMap{{"index", 0}, {"kind", "video"}, {"durationUs", StillImage::defaultDurationUs}, {"canvas", canvas}}});
        return;
    }
    auto *probe = new QMediaPlayer(this);
    const auto finish = [probe, publish](bool loaded) {
        if (probe->property("finished").toBool()) return;
        probe->setProperty("finished", true);
        const auto streams = primaryMediaStreams(*probe, loaded);
        probe->setSource({});
        probe->deleteLater();
        publish(streams);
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
