#include "SubtitleFile.h"
#include "QuranText.h"

#include <QFile>
#include <QRegularExpression>
#include <QSaveFile>
#include <QSet>
#include <QStringConverter>
#include <QStringList>

#include <algorithm>
#include <limits>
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

/** Converts a checked SubRip timestamp to project microseconds. */
qint64 parseTimestamp(QStringView text)
{
    constexpr qint64 usPerHour = 3600000000;
    const qsizetype hoursEnd = text.size() - 10;
    bool validHours;
    const qint64 hours = text.first(hoursEnd).toLongLong(&validHours);
    if (!validHours || hours >= std::numeric_limits<qint64>::max() / usPerHour)
        return -1;
    return hours * usPerHour + text.sliced(hoursEnd + 1, 2).toLongLong() * 60000000
        + text.sliced(hoursEnd + 4, 2).toLongLong() * 1000000 + text.last(3).toLongLong() * 1000;
}

/** Recognizes cue separators while preserving non-ASCII spaces in cue text. */
bool isBlankLine(const QString &line)
{
    /** Allows padding around a blank separator line. */
    return std::all_of(line.cbegin(), line.cend(), [](QChar c) { return c == ' ' || c == '\t'; });
}

/** Turns common SubRip formatting into editable plain text. */
QString unescapeCue(QString text)
{
    static const QRegularExpression styles(QStringLiteral(R"(</?(?:b|i|u|s|font)(?:[ \t]+[^<>]*)?>)"),
                                           QRegularExpression::CaseInsensitiveOption);
    text.remove(styles);
    return text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'")
        .replace("&nbsp;", QString(QChar(0x00a0))).replace("&amp;", "&");
}

/** Parses every SubRip cue, with leading cue numbers and optional positioning. */
QVariantList subRipCues(QString text)
{
    text.replace("\r\n", "\n").replace('\r', '\n');
    const auto lines = text.split('\n');
    static const QRegularExpression cueNumber(QStringLiteral(R"(\A[0-9]+\z)"));
    static const QString time = QStringLiteral(R"(([0-9]{2,}:[0-5][0-9]:[0-5][0-9][,.][0-9]{3}))");
    static const QRegularExpression boundary(
        QStringLiteral(R"(\A%1[ \t]+-->[ \t]+%1(?:[ \t]+X1:[0-9]+[ \t]+X2:[0-9]+[ \t]+Y1:[0-9]+[ \t]+Y2:[0-9]+)?\z)")
            .arg(time));
    QVariantList cues;
    qsizetype index = 0;
    while (index < lines.size()) {
        if (isBlankLine(lines[index])) {
            ++index;
            continue;
        }
        if (!cueNumber.match(lines[index++].trimmed()).hasMatch() || index == lines.size())
            return {};
        const auto timing = boundary.match(lines[index++].trimmed());
        if (!timing.hasMatch())
            return {};
        const qint64 in = parseTimestamp(timing.capturedView(1));
        const qint64 out = parseTimestamp(timing.capturedView(2));
        if (in < 0 || out <= in)
            return {};

        QStringList body;
        while (index < lines.size() && !isBlankLine(lines[index])) {
            if (index + 1 < lines.size() && cueNumber.match(lines[index].trimmed()).hasMatch()
                && boundary.match(lines[index + 1].trimmed()).hasMatch())
                return {};
            body.append(lines[index++]);
        }
        const QString cue = unescapeCue(body.join('\n'));
        if (cue.trimmed().isEmpty())
            return {};
        cues.append(QVariantMap{{"inUs", in}, {"outUs", out}, {"text", cue}});
    }
    return cues;
}

/** Publishes complete local files atomically or writes to a selected Android document. */
bool writeTextFile(const QUrl &destination, const QByteArray &contents)
{
    if (destination.isLocalFile()) {
        QSaveFile file(destination.toLocalFile());
        return file.open(QIODevice::WriteOnly) && file.write(contents) == contents.size() && file.commit();
    }
    if (destination.scheme() != "content")
        return false;
    QFile file(destination.toString(QUrl::FullyEncoded));
    if (!file.open(QIODevice::WriteOnly | QIODevice::Truncate))
        return false;
    const bool saved = file.write(contents) == contents.size() && file.flush();
    file.close();
    return saved && file.error() == QFileDevice::NoError;
}

}

bool SubtitleFile::available(const QVariantMap &project) const
{
    return !outputCues(project).isEmpty();
}

QString SubtitleFile::save(const QVariantMap &project, const QUrl &destination, bool webVtt) const
{
    auto cues = outputCues(project);
    if (cues.isEmpty())
        return qtTrId("editor.export.noSubtitles");
    /** Orders independent clips by timeline start, retaining the manifest order for ties. */
    std::stable_sort(cues.begin(), cues.end(), [](const QVariantMap &a, const QVariantMap &b) {
        return a.value("inUs").toLongLong() < b.value("inUs").toLongLong();
    });

    QString contents = webVtt ? QStringLiteral("WEBVTT\n\n") : QString{};
    qsizetype number = 1;
    for (const QVariantMap &cue : std::as_const(cues)) {
        const QString text = QuranText::clipText(cue);
        if (text.trimmed().isEmpty())
            return qtTrId("editor.subtitle.unavailable");
        const qint64 inMs = (cue.value("inUs").toLongLong() + 500) / 1000;
        const qint64 outMs = qMax(inMs + 1, (cue.value("outUs").toLongLong() + 500) / 1000);
        if (!webVtt)
            contents += QString::number(number++) + '\n';
        contents += timestamp(inMs, webVtt) + " --> " + timestamp(outMs, webVtt) + '\n';
        contents += escapeCue(text) + "\n\n";
    }
    return writeTextFile(destination, contents.toUtf8()) ? QString{} : qtTrId("editor.export.subtitleWriteError");
}

QString SubtitleFile::saveChapters(const QVariantMap &project, const QUrl &destination) const
{
    auto markers = project.value("markers").toList();
    if (markers.isEmpty())
        return qtTrId("editor.export.noChapters");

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
    return writeTextFile(destination, contents.toUtf8()) ? QString{} : qtTrId("editor.export.chapterWriteError");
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
    const auto encoding = QStringConverter::encodingForData(bytes).value_or(QStringConverter::Utf8);
    QStringDecoder decode(encoding, QStringConverter::Flag::Stateless);
    const QString text = decode(bytes);
    const auto cues = !decode.hasError() && !text.contains(QChar::Null) ? subRipCues(text) : QVariantList{};
    return cues.isEmpty() ? QVariantMap{{"error", qtTrId("editor.subtitle.srtInvalid")}}
                          : QVariantMap{{"cues", cues}};
}
