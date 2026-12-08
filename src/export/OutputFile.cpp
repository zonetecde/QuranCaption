#include "OutputFile.h"

#include <QFile>
#include <QSaveFile>
#include <QUrl>

bool OutputFile::write(const QUrl &destination, const std::function<bool(QIODevice &)> &writeContents,
                       const std::function<bool()> &canCommit)
{
    if (destination.isLocalFile()) {
        QSaveFile file(destination.toLocalFile());
        return file.open(QIODevice::WriteOnly) && writeContents(file) && (!canCommit || canCommit()) && file.commit();
    }
    if (destination.scheme() != "content")
        return false;
    QFile file(destination.toString(QUrl::FullyEncoded));
    if (!file.open(QIODevice::WriteOnly | QIODevice::Truncate))
        return false;
    const bool saved = writeContents(file) && file.flush();
    file.close();
    return saved && file.error() == QFileDevice::NoError;
}
