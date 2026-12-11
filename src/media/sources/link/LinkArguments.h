#pragma once

#include <QStringList>
#include <QVariantMap>

namespace LinkArguments {
/** Validates the HTTP(S) source, output mode and optional V3 quality and time range. */
QStringList build(const QString &url, const QVariantMap &options, QString *error);
}
