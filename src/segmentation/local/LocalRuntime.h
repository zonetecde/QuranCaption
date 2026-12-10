#pragma once

#include "LocalProcess.h"
#include <QVariantList>

namespace LocalRuntime {
/** Prepares the local engine, aligns one private WAV and returns cues or an actionable error. */
QVariantList align(const QString &wavPath, QString *error, const LocalProcess::Progress &progress);
}
