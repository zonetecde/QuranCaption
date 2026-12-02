#include "ProjectStore.h"

#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QSaveFile>
#include <QSet>
#include <QUuid>

#include <numeric>

namespace {

const QString manifestName = QStringLiteral("project.json");
const QString recitation = QStringLiteral("recitation");
const QString captionVideo = QStringLiteral("captionVideo");
const QString notSet = QStringLiteral("notSet");
constexpr qint64 maxJsonInteger = 9007199254740991;

/** Accepts a non-null UUID in its hyphenated representation. */
bool validId(const QString &id)
{
    const QUuid uuid = QUuid::fromString(id);
    return !uuid.isNull() && id.compare(uuid.toString(QUuid::WithoutBraces), Qt::CaseInsensitive) == 0;
}

/** Checks that the workflow is supported by the v1 project library. */
bool validWorkflow(const QString &workflow)
{
    return workflow == recitation || workflow == captionVideo;
}

/** Checks that a project status belongs to the v1 library. */
bool validStatus(const QString &status)
{
    static const QSet<QString> statuses{notSet, "toCaption", "toTranslate", "toReview", "toExport", "exported"};
    return statuses.contains(status);
}

/** Reads an exact nonnegative JSON integer within the v1 range. */
qint64 manifestInteger(const QJsonValue &value)
{
    const qint64 number = value.toInteger(-1);
    return number >= 0 && number <= maxJsonInteger ? number : -1;
}

/** Validates dimensions and the reduced frame-rate fraction. */
bool validCanvas(const QJsonObject &canvas)
{
    const qint64 fpsNum = manifestInteger(canvas.value("fpsNum"));
    const qint64 fpsDen = manifestInteger(canvas.value("fpsDen"));
    return canvas.size() == 4 && manifestInteger(canvas.value("width")) > 0
        && manifestInteger(canvas.value("height")) > 0 && fpsNum > 0 && fpsDen > 0
        && std::gcd(fpsNum, fpsDen) == 1;
}

}

ProjectStore::ProjectStore(const QString &projectsDirectory, QObject *parent)
    : QObject(parent), m_directory(projectsDirectory)
{
    for (const QString &id : m_directory.entryList(QDir::Dirs | QDir::NoDotAndDotDot | QDir::NoSymLinks)) {
        if (!validId(id) || !m_directory.exists(id + '/' + manifestName))
            continue;
        QString error;
        const QVariantMap project = readProject(id, error);
        if (!project.isEmpty())
            m_projects.append(project);
        else if (m_errorMessage.isEmpty())
            m_errorMessage = error;
    }
}

bool ProjectStore::createProject(const QString &title, const QString &workflow,
                                 const QString &orientation, const QString &status)
{
    const QString name = title.trimmed();
    if (name.isEmpty())
        return fail(qtTrId("project.error.titleRequired"));
    if (!validWorkflow(workflow) || !validStatus(status)
        || (orientation != "portrait" && orientation != "landscape" && orientation != "square"))
        return fail(qtTrId("project.error.invalidOptions"));

    const QString id = QUuid::createUuid().toString(QUuid::WithoutBraces);
    const QJsonObject canvas{{"width", orientation == "landscape" ? 1920 : 1080},
                             {"height", orientation == "portrait" ? 1920 : 1080}, {"fpsNum", 30}, {"fpsDen", 1}};
    const QJsonObject manifest{
        {"schemaVersion", 1}, {"id", id}, {"revision", 0}, {"title", name}, {"initialWorkflow", workflow},
        {"projectStatus", status}, {"canvas", canvas},
        {"assets", QJsonArray{}}, {"tracks", QJsonArray{}}, {"clips", QJsonArray{}},
    };

    if (!m_directory.mkpath(QStringLiteral(".")) || !m_directory.mkdir(id))
        return fail(qtTrId("project.error.createFolder"));
    const QByteArray contents = QJsonDocument(manifest).toJson();
    bool saved;
    {
        QSaveFile file(m_directory.filePath(id + '/' + manifestName));
        saved = file.open(QIODevice::WriteOnly) && file.write(contents) == contents.size() && file.commit();
    }
    if (!saved) {
        m_directory.rmdir(id);
        return fail(qtTrId("project.error.save"));
    }

    m_currentProject = manifest.toVariantMap();
    m_projects.prepend(m_currentProject);
    setErrorMessage({});
    emit projectsChanged();
    emit currentProjectChanged();
    return true;
}

bool ProjectStore::openProject(const QString &id)
{
    QString error;
    const QVariantMap project = readProject(id, error);
    if (project.isEmpty())
        return fail(error);

    setErrorMessage({});
    if (m_currentProject != project) {
        m_currentProject = project;
        emit currentProjectChanged();
    }
    return true;
}

void ProjectStore::closeProject()
{
    setErrorMessage({});
    if (m_currentProject.isEmpty())
        return;
    m_currentProject.clear();
    emit currentProjectChanged();
}

QVariantMap ProjectStore::readProject(const QString &id, QString &error) const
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
    const QJsonDocument document = QJsonDocument::fromJson(contents);
    QJsonObject manifest = document.object();
    if (!document.isObject() || manifestInteger(manifest.value("schemaVersion")) < 1) {
        error = qtTrId("project.error.invalidManifest");
        return {};
    }
    if (manifest.value("schemaVersion").toInteger() != 1) {
        error = qtTrId("project.error.unsupportedVersion");
        return {};
    }

    // Drop the retired creation field from the in-memory manifest of earlier v1 projects.
    manifest.remove("presetId");
    static const QSet<QString> supportedKeys{"schemaVersion", "id", "revision", "title", "initialWorkflow",
                                             "projectStatus", "canvas", "assets", "tracks", "clips"};
    for (auto entry = manifest.constBegin(); entry != manifest.constEnd(); ++entry) {
        if (!supportedKeys.contains(entry.key())) {
            error = qtTrId("project.error.unsupportedFeatures");
            return {};
        }
    }

    const QJsonValue workflow = manifest.value("initialWorkflow");
    const QString workflowId = workflow.isUndefined() ? recitation : workflow.toString();
    const QJsonValue status = manifest.value("projectStatus");
    const QString statusId = status.isUndefined() ? notSet : status.toString();
    if (manifest.value("id").toString() != id || manifestInteger(manifest.value("revision")) < 0
        || manifest.value("title").toString().trimmed().isEmpty() || !validWorkflow(workflowId)
        || !validStatus(statusId) || !validCanvas(manifest.value("canvas").toObject())) {
        error = qtTrId("project.error.invalidManifest");
        return {};
    }

    for (const QString &key : {QStringLiteral("assets"), QStringLiteral("tracks"), QStringLiteral("clips")}) {
        const QJsonValue collection = manifest.value(key);
        if (!collection.isArray()) {
            error = qtTrId("project.error.invalidManifest");
            return {};
        }
        if (!collection.toArray().isEmpty()) {
            error = qtTrId("project.error.unsupportedFeatures");
            return {};
        }
    }

    manifest["initialWorkflow"] = workflowId;
    manifest["projectStatus"] = statusId;
    return manifest.toVariantMap();
}

bool ProjectStore::fail(const QString &message)
{
    setErrorMessage(message);
    return false;
}

void ProjectStore::setErrorMessage(const QString &message)
{
    if (m_errorMessage == message)
        return;
    m_errorMessage = message;
    emit errorMessageChanged();
}
