#pragma once

#include <QProcessEnvironment>
#include <atomic>
#include <functional>

namespace LinkProcess {
using Line = std::function<void(const QByteArray &)>;
/** Runs a desktop process on the calling worker and stops its child processes on cancellation. */
bool run(const QString &tool, const QStringList &arguments, const std::atomic_bool &canceled,
         QString *error, const Line &line = {}, const QString &directory = {},
         const QProcessEnvironment &environment = QProcessEnvironment::systemEnvironment(), int timeoutMs = 0);
}
