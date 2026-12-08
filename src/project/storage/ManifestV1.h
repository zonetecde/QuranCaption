#pragma once

#include "project/document/TimelineTypes.h"
#include <QJsonObject>
#include <QRegularExpression>
#include <QSet>
#include <QUuid>
#include <numeric>

namespace ProjectData {

inline const QString recitation = QStringLiteral("recitation");
inline const QString captionVideo = QStringLiteral("captionVideo");
inline const QString notSet = QStringLiteral("notSet");

/** Accepts a non-null UUID in its hyphenated representation. */
bool validId(const QString &id);

/** Checks that the workflow is supported by the v1 project library. */
bool validWorkflow(const QString &workflow);

/** Checks that a project status belongs to the v1 library. */
bool validStatus(const QString &status);

/** Reads an exact nonnegative JSON integer within the v1 range. */
qint64 manifestInteger(const QJsonValue &value);

/** Validates dimensions and the reduced frame-rate fraction. */
bool validCanvas(const QJsonObject &canvas);

/** Decodes and validates a stored manifest, applying historical v1 defaults. */
QVariantMap readV1Manifest(const QByteArray &contents, const QString &id, QString &error);

}
