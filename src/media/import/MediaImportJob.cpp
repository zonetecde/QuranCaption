#include "MediaImportJob.h"

#include "MediaProbe.h"
#include "StillImage.h"
#include "project/document/TimelineQueries.h"
#include "project/session/EditSession.h"

#include <QCryptographicHash>
#include <QFileInfo>
#include <QMediaPlayer>
#include <QRegularExpression>
#include <QSaveFile>
#include <QThread>
#include <QTimer>

#include <memory>

namespace {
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

MediaImportJob::~MediaImportJob()
{
    if (m_writer) {
        m_writer->requestInterruption();
        m_writer->wait();
    }
    if (!m_unpublishedFile.isEmpty())
        QFile::remove(m_unpublishedFile);
}

QVariant MediaImportJob::projectId() const
{
    return m_session.currentProject().value("id");
}

void MediaImportJob::start(const QUrl &source, const QString &relocateId, Publish publish)
{
    const QDir &directory = m_session.repository().directory();
    const QString projectId = this->projectId().toString();
    if (m_running || projectId.isEmpty())
        return;
    if (!source.isLocalFile() && source.scheme() != "content") {
        m_session.fail(qtTrId("editor.mediaBin.copyError"));
        return;
    }
    const QString original = source.isLocalFile() ? source.toLocalFile() : source.toString(QUrl::FullyEncoded);
    QFile input(original);
    const QFileInfo originalInfo(input);
    const QString name = originalInfo.fileName().isEmpty() ? source.fileName() : originalInfo.fileName();
    const QString suffix = originalInfo.suffix().toLower();
    static const QRegularExpression safeSuffix(QStringLiteral("^[a-z0-9]{1,6}$"));
    const QString assetId = ProjectData::newId();
    const QString relativePath = QStringLiteral("assets/") + assetId
        + (safeSuffix.match(suffix).hasMatch() ? QStringLiteral(".") + suffix : QStringLiteral(".media"));
    const QString destination = directory.filePath(projectId + '/' + relativePath);
    const QString assetsFolder = projectId + QStringLiteral("/assets");
    const QFileInfo folder(directory.filePath(assetsFolder));
    if (folder.isSymLink() || folder.isJunction() || !directory.mkpath(assetsFolder)) {
        m_session.fail(qtTrId("editor.mediaBin.copyError"));
        return;
    }
    m_running = true;
    m_publish = std::move(publish);
    emit runningChanged();
    m_session.setErrorMessage({});

    const auto digest = std::make_shared<QByteArray>();
    const auto stillSize = std::make_shared<QSize>();
    auto *writer = QThread::create([original, destination, digest, stillSize, relocateId] {
        QFile sourceFile(original);
        *digest = copyMedia(sourceFile, destination);
        if (!digest->isEmpty() && relocateId.isEmpty())
            *stillSize = StillImage::read(destination).size();
    });
    m_unpublishedFile = destination;
    m_writer = writer;
    writer->setParent(this);
    connect(&m_session, &EditSession::currentProjectChanged, writer, [this, writer, projectId] {
        if (this->projectId() != projectId)
            writer->requestInterruption();
    });
    connect(writer, &QThread::finished, this, [this, writer, digest, stillSize, projectId, destination, assetId, relativePath, name, relocateId] {
        m_writer = nullptr;
        writer->deleteLater();
        const bool sameProject = this->projectId() == projectId && !writer->isInterruptionRequested();
        if (sameProject && !digest->isEmpty() && relocateId.isEmpty()) {
            probeMedia(projectId, destination, {{"id", assetId}, {"path", relativePath},
                       {"name", name}, {"sha256", QString::fromLatin1(*digest)}}, *stillSize);
            return;
        }
        bool saved = false;
        if (sameProject && !digest->isEmpty()) {
            auto project = m_session.currentProject();
            auto assets = project.value("assets").toList();
            const auto index = ProjectData::indexOfId(assets, relocateId);
            auto asset = assets.value(index).toMap();
            if (index >= 0 && asset.value("sha256").toByteArray().toLower() == *digest) {
                asset["path"] = relativePath;
                asset["name"] = name;
                assets[index] = asset;
                project["assets"] = assets;
                saved = m_session.commitEdit(std::move(project));
            } else {
                m_session.fail(qtTrId("editor.mediaBin.relocateMismatch"));
            }
        } else if (sameProject) {
            m_session.fail(qtTrId("editor.mediaBin.copyError"));
        }
        if (!saved && !digest->isEmpty())
            QFile::remove(destination);
        m_unpublishedFile.clear();
        m_running = false;
        emit runningChanged();
    });
    writer->start();
}
