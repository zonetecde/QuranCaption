#pragma once

#include <QString>
#include <atomic>

namespace AndroidModels {
/** Returns the verified Hafs model directory, acquiring missing or damaged files on explicit local use. */
QString prepare(const std::atomic_bool &canceled, QString &error);
}
