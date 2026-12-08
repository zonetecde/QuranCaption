#pragma once

#include <functional>

class QIODevice;
class QUrl;

namespace OutputFile {

/** Publishes a complete local file atomically or writes directly to a selected Android document. */
bool write(const QUrl &destination, const std::function<bool(QIODevice &)> &writeContents,
           const std::function<bool()> &canCommit = {});

}
