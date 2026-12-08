#pragma once

#include "ui/project/ProjectStore.h"

#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QTemporaryDir>

namespace ProjectFixtures {

inline const QString fixtureId = QStringLiteral("00000000-0000-4000-8000-000000000200");
inline const QString assetId = QStringLiteral("00000000-0000-4000-8000-000000000201");

/** Supplies the original minimal v1 example, without optional creation fields. */
QJsonObject minimalManifest();
/** Supplies one imported MP4 with independent video and audio streams. */
QJsonObject mediaManifest();
/** Places a fixture alongside an orphaned temporary file to simulate an interruption. */
QString writeManifest(const QTemporaryDir &directory, const QByteArray &contents);
/** Calls the public editor command through the same Qt interface as QML. */
QString saveSubtitle(ProjectStore &store, const QString &id, const QString &text, qint64 in, qint64 out);

}
