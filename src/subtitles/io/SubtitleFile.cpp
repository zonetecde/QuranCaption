#include "SubtitleFile.h"
#include "SrtCodec.h"
#include "TimedTextWriter.h"
#include "export/OutputFile.h"

#include <QCoreApplication>
#include <QFile>

namespace {

/** Publishes complete local files atomically or writes to a selected Android document. */
bool writeTextFile(const QUrl &destination, const QByteArray &contents)
{
    return OutputFile::write(destination, [&contents](QIODevice &file) {
        return file.write(contents) == contents.size();
    });
}

}

bool SubtitleFile::available(const QVariantMap &project) const
{
    return TimedTextWriter::hasCues(project);
}

QString SubtitleFile::save(const QVariantMap &project, const QUrl &destination, bool webVtt) const
{
    QString error;
    const QString contents = TimedTextWriter::subtitles(project, webVtt, error);
    if (!error.isEmpty())
        return error;
    return writeTextFile(destination, contents.toUtf8()) ? QString{} : qtTrId("editor.export.subtitleWriteError");
}

QString SubtitleFile::saveChapters(const QVariantMap &project, const QUrl &destination) const
{
    const auto markers = project.value("markers").toList();
    if (markers.isEmpty())
        return qtTrId("editor.export.noChapters");
    return writeTextFile(destination, TimedTextWriter::chapters(markers).toUtf8())
        ? QString{} : qtTrId("editor.export.chapterWriteError");
}

QVariantMap SubtitleFile::readSrt(const QUrl &source) const
{
    if (!source.isLocalFile() && source.scheme() != "content")
        return {{"error", qtTrId("editor.subtitle.srtReadError")}};
    QFile file(source.isLocalFile() ? source.toLocalFile() : source.toString(QUrl::FullyEncoded));
    if (!file.open(QIODevice::ReadOnly))
        return {{"error", qtTrId("editor.subtitle.srtReadError")}};
    const QByteArray bytes = file.readAll();
    if (file.error() != QFileDevice::NoError)
        return {{"error", qtTrId("editor.subtitle.srtReadError")}};
    const auto cues = SrtCodec::decode(bytes);
    return cues.isEmpty() ? QVariantMap{{"error", qtTrId("editor.subtitle.srtInvalid")}}
                          : QVariantMap{{"cues", cues}};
}
