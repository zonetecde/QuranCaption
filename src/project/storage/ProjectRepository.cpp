#include "ProjectRepository.h"

#include "ManifestV1.h"
#include "ManifestTimeline.h"
#include "project/document/TimelineQueries.h"

#include <QCoreApplication>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QSaveFile>

using namespace ProjectData;

namespace {
const QString manifestName = QStringLiteral("project.json");

/** Replaces the committed manifest atomically. */
bool writeManifest(const QString &path, const QJsonObject &manifest)
{
    const QByteArray contents = QJsonDocument(manifest).toJson();
    QSaveFile file(path);
    return file.open(QIODevice::WriteOnly) && file.write(contents) == contents.size() && file.commit();
}

/** Returns the empty document result and records the reason creation failed. */
QVariantMap creationError(QString &error, const QString &message)
{
    error = message;
    return {};
}
}

QStringList ProjectRepository::projectIds() const
{
    QStringList ids;
    for (const QString &id : m_directory.entryList(QDir::Dirs | QDir::NoDotAndDotDot | QDir::NoSymLinks)) {
        if (validId(id) && m_directory.exists(id + '/' + manifestName))
            ids.append(id);
    }
    return ids;
}

QVariantMap ProjectRepository::create(const QString &title, const QString &workflow,
                                      const QString &orientation, const QString &status, QString &error) const
{
    const QString name = title.trimmed();
    if (name.isEmpty())
        return creationError(error, qtTrId("project.error.titleRequired"));
    if (!validWorkflow(workflow) || !validStatus(status)
        || (orientation != "portrait" && orientation != "landscape" && orientation != "square"))
        return creationError(error, qtTrId("project.error.invalidOptions"));

    const QString id = newId();
    const QJsonObject canvas{{"width", orientation == "landscape" ? 1920 : 1080},
                             {"height", orientation == "portrait" ? 1920 : 1080}, {"fpsNum", 30}, {"fpsDen", 1}};
    QJsonObject manifest{
        {"schemaVersion", 1}, {"id", id}, {"revision", 0}, {"title", name}, {"initialWorkflow", workflow},
        {"projectStatus", status}, {"canvas", canvas},
        {"assets", QJsonArray{}}, {"tracks", QJsonArray{}}, {"clips", QJsonArray{}},
    };

    if (workflow == recitation) {
        manifest["segmentationMode"] = "ai";
        const QString trackId = newId();
        manifest["quranTrackId"] = trackId;
        manifest["tracks"] = QJsonArray{QJsonObject{{"id", trackId}, {"kind", "subtitle"},
                                                   {"name", qtTrId("editor.timeline.quranTrack")}}};
    }

    if (!m_directory.mkpath(QStringLiteral(".")) || !m_directory.mkdir(id))
        return creationError(error, qtTrId("project.error.createFolder"));
    if (!writeManifest(m_directory.filePath(id + '/' + manifestName), manifest)) {
        m_directory.rmdir(id);
        return creationError(error, qtTrId("project.error.save"));
    }

    return manifest.toVariantMap();
}

QVariantMap ProjectRepository::load(const QString &id, QString &error) const
{
    if (!validId(id)) {
        error = qtTrId("project.error.invalidId");
        return {};
    }

    const QFileInfo folder(m_directory.filePath(id));
    const QFileInfo manifestFile(folder.filePath() + '/' + manifestName);
    QFile file(manifestFile.filePath());
    if (!folder.isDir() || folder.isSymLink() || folder.isJunction() || !manifestFile.isFile()
        || manifestFile.isSymLink() || !file.open(QIODevice::ReadOnly)) {
        error = qtTrId("project.error.read");
        return {};
    }
    const QByteArray contents = file.readAll();
    if (file.error() != QFileDevice::NoError) {
        error = qtTrId("project.error.read");
        return {};
    }
    return readV1Manifest(contents, id, error);
}

QString ProjectRepository::save(const QVariantMap &project) const
{
    const auto manifest = QJsonObject::fromVariantMap(project);
    if (!validTimeline(manifest))
        return qtTrId("project.error.invalidManifest");
    const QString id = project.value("id").toString();
    return writeManifest(m_directory.filePath(id + '/' + manifestName), manifest)
        ? QString{} : qtTrId("project.error.save");
}

QUrl ProjectRepository::assetUrl(const QVariantMap &project, const QString &assetId) const
{
    const auto asset = byId(project.value("assets").toList(), assetId);
    if (asset.isEmpty())
        return {};
    const QString id = project.value("id").toString();
    const QDir folder(m_directory.filePath(id));
    const QString root = folder.canonicalPath();
    const QFileInfo file(folder.filePath(asset.value("path").toString()));
    const QString path = file.canonicalFilePath();
    if (root.isEmpty() || !file.isFile() || !path.startsWith(root + "/assets/"))
        return {};
    return QUrl::fromLocalFile(path);
}
