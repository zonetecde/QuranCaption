#include "ManifestV1.h"
#include "media/sources/MediaFilters.h"

#include "ManifestTimeline.h"

#include <QCoreApplication>
#include <QJsonDocument>

namespace ProjectData {

bool validId(const QString &id)
{
    const QUuid uuid = QUuid::fromString(id);
    return !uuid.isNull() && id.compare(uuid.toString(QUuid::WithoutBraces), Qt::CaseInsensitive) == 0;
}

bool validWorkflow(const QString &workflow)
{
    return workflow == recitation || workflow == captionVideo;
}

bool validStatus(const QString &status)
{
    static const QSet<QString> statuses{notSet, "toCaption", "toTranslate", "toReview", "toExport", "exported"};
    return statuses.contains(status);
}

qint64 manifestInteger(const QJsonValue &value)
{
    const qint64 number = value.toInteger(-1);
    return number >= 0 && number <= maxJsonInteger ? number : -1;
}

bool validCanvas(const QJsonObject &canvas)
{
    const qint64 fpsNum = manifestInteger(canvas.value("fpsNum"));
    const qint64 fpsDen = manifestInteger(canvas.value("fpsDen"));
    const auto background = canvas.value("background");
    static const QRegularExpression rgb(QStringLiteral("\\A#[0-9a-fA-F]{6}\\z"));
    const bool validBackground = background.isUndefined() || rgb.match(background.toString()).hasMatch();
    return canvas.size() == (background.isUndefined() ? 4 : 5) && validBackground
        && manifestInteger(canvas.value("width")) > 0
        && manifestInteger(canvas.value("height")) > 0 && fpsNum > 0 && fpsDen > 0
        && std::gcd(fpsNum, fpsDen) == 1;
}

QVariantMap readV1Manifest(const QByteArray &contents, const QString &id, QString &error)
{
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
                                             "projectStatus", "canvas", "assets", "tracks", "clips", "avLinks", "markers", "quranTrackId", "canvasOfferAnswered", "segmentationMode", "mediaFilters"};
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
    const auto mode = manifest.value("segmentationMode");
    const auto filters = manifest.value("mediaFilters");
    const auto entries = filters.toObject();
    for (auto it = entries.begin(); it != entries.end(); ++it) {
        if (!MediaFilters::accepts(it.key(), it.value().toVariant())) {
            error = qtTrId("project.error.invalidManifest");
            return {};
        }
    }
    if (manifest.value("id").toString() != id || manifestInteger(manifest.value("revision")) < 0
        || manifest.value("title").toString().trimmed().isEmpty() || !validWorkflow(workflowId)
        || (manifest.contains("canvasOfferAnswered") && !manifest.value("canvasOfferAnswered").isBool())
        || (!mode.isUndefined() && (workflowId != recitation || (mode != "ai" && mode != "manual")))
        || (!filters.isUndefined() && !filters.isObject())
        || !validStatus(statusId) || !validCanvas(manifest.value("canvas").toObject())) {
        error = qtTrId("project.error.invalidManifest");
        return {};
    }

    manifest["initialWorkflow"] = workflowId;
    if (!validTimeline(manifest)) {
        error = qtTrId("project.error.invalidManifest");
        return {};
    }

    manifest["projectStatus"] = statusId;
    return manifest.toVariantMap();
}

}
