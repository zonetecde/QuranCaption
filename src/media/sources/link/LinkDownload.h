#pragma once

#include "LinkTools.h"
#include <QVariantMap>

namespace LinkDownload {
/** Stages one media file and transfers its ownership to the caller on success. */
QVariantMap fetch(const QStringList &arguments, const QVariantMap &options, const std::atomic_bool &canceled,
                  QString *error, const LinkTools::Progress &progress);
}
