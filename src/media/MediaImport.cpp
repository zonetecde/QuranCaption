#include "project/ProjectStore.h"

#include <QCryptographicHash>
#include <QFile>
#include <QFileInfo>
#include <QMediaMetaData>
#include <QMediaPlayer>
#include <QRegularExpression>
#include <QSaveFile>
#include <QSize>
#include <QThread>
#include <QTimer>
#include <QUuid>

#include <cmath>
#include <memory>
#include <numeric>

namespace {

/** Captures the video dimensions and normalizes its nominal rate. */
QVariantMap mediaCanvas(const QMediaMetaData &track, const QMediaMetaData &container)
{
    QSize size = track.value(QMediaMetaData::Resolution).toSize();
    if (size.isEmpty())
        size = container.value(QMediaMetaData::Resolution).toSize();
    if (size.isEmpty())
        return {};

    const auto orientation = track.value(QMediaMetaData::Orientation);
    if ((orientation.isValid() ? orientation : container.value(QMediaMetaData::Orientation)).toInt() % 180 != 0)
        size.transpose();
    QVariantMap canvas{{"width", size.width()}, {"height", size.height()}};

    double fps = track.value(QMediaMetaData::VideoFrameRate).toDouble();
    if (!(fps > 0))
        fps = container.value(QMediaMetaData::VideoFrameRate).toDouble();
    if (std::isfinite(fps) && fps >= 0.001 && fps <= 1000) {
        const auto broadcast = qRound64(fps * 1001 / 1000) * 1000;
        const bool broadcastRate = broadcast == 24000 || broadcast == 30000 || broadcast == 48000
            || broadcast == 60000 || broadcast == 120000;
        if (broadcastRate && std::abs(fps - broadcast / 1001.0) < 0.005) {
            canvas["fpsNum"] = broadcast;
            canvas["fpsDen"] = 1001;
        } else {
            const auto count = qRound64(fps * 1000);
            const auto divisor = std::gcd(count, 1000LL);
            canvas["fpsNum"] = count / divisor;
            canvas["fpsDen"] = 1000 / divisor;
        }
    }
    return canvas;
}

/** Copies a source sequentially and returns the digest only after the private file is complete. */
QByteArray copyMedia(QFile &source, const QString &destination)
{
    QSaveFile copy(destination);
    if (!source.open(QIODevice::ReadOnly) || !copy.open(QIODevice::WriteOnly))
        return {};
    QCryptographicHash digest(QCryptographicHash::Sha256);
    while (!QThread::currentThread()->isInterruptionRequested()) {
        const QByteArray block = source.read(1024 * 1024);
        if (block.isEmpty())
            break;
        if (copy.write(block) != block.size())
            return {};
        digest.addData(block);
    }
    if (QThread::currentThread()->isInterruptionRequested() || source.error() != QFileDevice::NoError || !copy.commit())
        return {};
    return digest.result().toHex();
}

}

void ProjectStore::importMedia(const QUrl &source)
{
    const QString projectId = m_currentProject.value("id").toString();
    if (m_importing || projectId.isEmpty())
        return;
    if (!source.isLocalFile() && source.scheme() != "content") {
        fail(qtTrId("editor.mediaBin.copyError"));
        return;
    }
    const QString original = source.isLocalFile() ? source.toLocalFile() : source.toString(QUrl::FullyEncoded);
    QFile input(original);
    const QFileInfo originalInfo(input);
    const QString name = originalInfo.fileName().isEmpty() ? source.fileName() : originalInfo.fileName();
    const QString suffix = originalInfo.suffix().toLower();
    static const QRegularExpression safeSuffix(QStringLiteral("^[a-z0-9]{1,6}$"));
    const QString assetId = QUuid::createUuid().toString(QUuid::WithoutBraces);
    const QString relativePath = QStringLiteral("assets/") + assetId
        + (safeSuffix.match(suffix).hasMatch() ? QStringLiteral(".") + suffix : QStringLiteral(".media"));
    const QString destination = m_directory.filePath(projectId + '/' + relativePath);
    const QString assetsFolder = projectId + QStringLiteral("/assets");
    const QFileInfo folder(m_directory.filePath(assetsFolder));
    if (folder.isSymLink() || folder.isJunction() || !m_directory.mkpath(assetsFolder)) {
        fail(qtTrId("editor.mediaBin.copyError"));
        return;
    }
    m_importing = true;
    emit importingChanged();
    setErrorMessage({});

    const auto digest = std::make_shared<QByteArray>();
    auto *writer = QThread::create([original, destination, digest] {
        QFile sourceFile(original);
        *digest = copyMedia(sourceFile, destination);
    });
    writer->setParent(this);
    connect(this, &ProjectStore::currentProjectChanged, writer, [this, writer, projectId] {
        if (m_currentProject.value("id") != projectId)
            writer->requestInterruption();
    });
    connect(writer, &QThread::finished, this, [this, writer, digest, projectId, destination, assetId, relativePath, name] {
        writer->deleteLater();
        const bool sameProject = m_currentProject.value("id") == projectId && !writer->isInterruptionRequested();
        if (sameProject && !digest->isEmpty()) {
            probeMedia(projectId, destination, {{"id", assetId}, {"path", relativePath},
                       {"name", name}, {"sha256", QString::fromLatin1(*digest)}});
            return;
        }
        if (!digest->isEmpty())
            QFile::remove(destination);
        if (sameProject)
            fail(qtTrId("editor.mediaBin.copyError"));
        m_importing = false;
        emit importingChanged();
    });
    writer->start();
}

void ProjectStore::probeMedia(const QString &projectId, const QString &destination, QVariantMap asset)
{
    auto *probe = new QMediaPlayer(this);

    /** Publishes the asset after probing, or removes the unpublished copy on failure. */
    const auto finish = [this, probe, projectId, destination, asset](bool loaded) {
        if (!m_importing || probe->property("finished").toBool())
            return;
        probe->setProperty("finished", true);
        const bool sameProject = m_currentProject.value("id") == projectId;
        const qint64 durationMs = loaded ? probe->duration() : 0;
        QVariantList streams;
        if (durationMs > 0 && durationMs <= 9007199254740LL && probe->isSeekable()) {
            /** Adds the primary track with its own duration when the backend exposes it. */
            const auto appendTrack = [&](const QString &kind, const QList<QMediaMetaData> &tracks) {
                if (tracks.isEmpty())
                    return;
                const qint64 trackMs = tracks.first().value(QMediaMetaData::Duration).toLongLong();
                const qint64 lengthMs = trackMs > 0 ? qMin(trackMs, durationMs) : durationMs;
                QVariantMap stream{{"index", streams.size()}, {"kind", kind}, {"durationUs", lengthMs * 1000}};
                if (kind == "video") {
                    const auto canvas = mediaCanvas(tracks.first(), probe->metaData());
                    if (!canvas.isEmpty())
                        stream["canvas"] = canvas;
                }
                streams.append(stream);
            };
            appendTrack("video", probe->videoTracks());
            appendTrack("audio", probe->audioTracks());
        }
        bool saved = false;
        if (sameProject && !streams.isEmpty()) {
            QVariantMap project = m_currentProject;
            auto assets = project.value("assets").toList();
            QVariantMap probedAsset = asset;
            probedAsset["streams"] = streams;
            assets.append(probedAsset);
            project["assets"] = assets;
            saved = commitEdit(project);
        } else if (sameProject) {
            fail(qtTrId("editor.mediaBin.invalidMedia"));
        }
        probe->setSource({});
        probe->deleteLater();
        if (!saved)
            QFile::remove(destination);
        m_importing = false;
        emit importingChanged();
    };

    connect(probe, &QMediaPlayer::mediaStatusChanged, probe, [finish](QMediaPlayer::MediaStatus status) {
        if (status == QMediaPlayer::LoadedMedia || status == QMediaPlayer::InvalidMedia)
            finish(status == QMediaPlayer::LoadedMedia);
    });
    connect(probe, &QMediaPlayer::errorOccurred, probe, [finish] { finish(false); });
    connect(this, &ProjectStore::currentProjectChanged, probe, [this, projectId, finish] {
        if (m_currentProject.value("id") != projectId)
            finish(false);
    });
    QTimer::singleShot(15000, probe, [finish] { finish(false); });
    probe->setSource(QUrl::fromLocalFile(destination));
}
