#pragma once

#include <QByteArray>
#include <QStringList>
#include <functional>

namespace LocalProcess {
using Progress = std::function<void(const QString &)>;

/** Runs one child in the alignment worker and stops it when the worker is interrupted. */
bool run(const QString &program, const QStringList &arguments, QString *error,
         QByteArray *output = nullptr, const Progress &progress = {});
}
