#include "TimedTextWriter.h"
#include "subtitles/corpus/QuranText.h"

#include <QCoreApplication>
#include <QSet>

#include <algorithm>
#include <utility>

namespace {

/** Collects clips on subtitle tracks included in the output. */
QList<QVariantMap> outputCues(const QVariantMap &project)
{
    QSet<QString> tracks;
    const auto projectTracks = project.value("tracks").toList();
    for (const QVariant &entry : projectTracks) {
        const auto track = entry.toMap();
        if (track.value("kind").toString() == "subtitle" && track.value("outputEnabled", true).toBool())
            tracks.insert(track.value("id").toString());
    }
    QList<QVariantMap> cues;
    const auto projectClips = project.value("clips").toList();
    for (const QVariant &entry : projectClips) {
        const auto clip = entry.toMap();
        if (tracks.contains(clip.value("trackId").toString()) && !QuranText::isSilence(clip.value("content").toMap()))
            cues.append(clip);
    }
    return cues;
}

/** Formats hour-inclusive timestamps using the format's decimal separator. */
QString timestamp(qint64 ms, bool webVtt)
{
    return QStringLiteral("%1:%2:%3%4%5")
        .arg(ms / 3600000, 2, 10, QLatin1Char('0'))
        .arg(ms / 60000 % 60, 2, 10, QLatin1Char('0'))
        .arg(ms / 1000 % 60, 2, 10, QLatin1Char('0'))
        .arg(QLatin1Char(webVtt ? '.' : ','))
        .arg(ms % 1000, 3, 10, QLatin1Char('0'));
}

/** Escapes literal text and keeps blank lines from ending a cue. */
QString escapeCue(QString text)
{
    text.replace("\r\n", "\n").replace('\r', '\n');
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    auto lines = text.split('\n');
    for (QString &line : lines) {
        if (line.trimmed().isEmpty())
            line = QChar(0x00a0);
    }
    return lines.join('\n');
}

}

bool TimedTextWriter::hasCues(const QVariantMap &project)
{
    return !outputCues(project).isEmpty();
}

QString TimedTextWriter::subtitles(const QVariantMap &project, bool webVtt, QString &error)
{
    auto cues = outputCues(project);
    if (cues.isEmpty()) {
        error = qtTrId("editor.export.noSubtitles");
        return {};
    }
    /** Orders independent clips by timeline start, retaining the manifest order for ties. */
    std::stable_sort(cues.begin(), cues.end(), [](const QVariantMap &a, const QVariantMap &b) {
        return a.value("inUs").toLongLong() < b.value("inUs").toLongLong();
    });

    QString contents = webVtt ? QStringLiteral("WEBVTT\n\n") : QString{};
    qsizetype number = 1;
    for (const QVariantMap &cue : std::as_const(cues)) {
        const QString text = QuranText::clipText(cue);
        if (text.trimmed().isEmpty()) {
            error = qtTrId("editor.subtitle.unavailable");
            return {};
        }
        const qint64 inMs = (cue.value("inUs").toLongLong() + 500) / 1000;
        const qint64 outMs = qMax(inMs + 1, (cue.value("outUs").toLongLong() + 500) / 1000);
        if (!webVtt)
            contents += QString::number(number++) + '\n';
        contents += timestamp(inMs, webVtt) + " --> " + timestamp(outMs, webVtt) + '\n';
        contents += escapeCue(text) + "\n\n";
    }
    return contents;
}

QString TimedTextWriter::chapters(const QVariantList &source)
{
    auto markers = source;

    /** Keeps markers in timeline order even when their names were added out of order. */
    std::stable_sort(markers.begin(), markers.end(), [](const QVariant &left, const QVariant &right) {
        return left.toMap().value("timeUs").toLongLong() < right.toMap().value("timeUs").toLongLong();
    });

    QString contents;
    qsizetype chapter = 1;
    for (const QVariant &entry : std::as_const(markers)) {
        const QVariantMap marker = entry.toMap();
        const qint64 seconds = marker.value("timeUs").toLongLong() / 1000000;
        const qint64 hours = seconds / 3600;
        if (hours > 0)
            contents += QString::number(hours) + ':';
        contents += QStringLiteral("%1:%2 ").arg(seconds / 60 % 60, hours > 0 ? 2 : 1, 10, QLatin1Char('0'))
            .arg(seconds % 60, 2, 10, QLatin1Char('0'));
        const QString name = marker.value("name").toString().simplified();
        contents += name.isEmpty() ? qtTrId("editor.export.unnamedChapter").arg(chapter) : name;
        contents += '\n';
        ++chapter;
    }
    return contents;
}
