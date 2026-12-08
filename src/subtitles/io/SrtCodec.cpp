#include "SrtCodec.h"

#include <QRegularExpression>
#include <QStringConverter>

#include <algorithm>
#include <limits>

namespace {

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

}

QVariantList SrtCodec::decode(const QByteArray &bytes)
{
    const auto encoding = QStringConverter::encodingForData(bytes).value_or(QStringConverter::Utf8);
    QStringDecoder decode(encoding, QStringConverter::Flag::Stateless);
    const QString text = decode(bytes);
    return !decode.hasError() && !text.contains(QChar::Null) ? subRipCues(text) : QVariantList{};
}
