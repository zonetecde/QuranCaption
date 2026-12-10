#pragma once

#include <QDir>
#include "LocalProcess.h"

namespace LocalPython {
/** Finds or installs a private Python runtime suitable for the upstream engine. */
QString prepare(const QDir &root, QString *error, const LocalProcess::Progress &progress);
}
