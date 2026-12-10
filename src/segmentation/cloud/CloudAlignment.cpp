#include "CloudAlignment.h"
#include "segmentation/AlignmentWord.h"

#include <QJsonArray>
#include <QJsonObject>
#include <utility>

namespace {
using namespace AlignmentWord;

/** Maps the aligner's special references onto the editor's predefined phrases. */
QString formulaId(QString name)
{
    name = name.toLower().simplified().remove('\'');
    if (name == "ameen") return QStringLiteral("amin");
    if (name.contains("hamidah")) return QStringLiteral("tahmeed");
    if (name.contains("salam")) return QStringLiteral("tasleem");
    if (name.startsWith("sadaq")) return QStringLiteral("sadaqa");
    static const QStringList formulas{"istiadha", "basmala", "amin", "takbir", "tahmeed", "tasleem"};
    return formulas.contains(name) ? name : QString{};
}

/** Builds one range within a single ayah, preserving its actual recording interval. */
QVariantMap fragment(const Reference &first, int lastWord, qint64 in, qint64 out)
{
    return {{"surah", first.surah}, {"ayah", first.ayah}, {"firstWord", first.number - 1},
            {"lastWord", lastWord - 1}, {"inUs", in}, {"outUs", out}};
}

/** Splits adjacent word timings at verse changes, omissions and repeated references. */
QVariantList timedRanges(const QJsonArray &words, qint64 in, qint64 out, const QString &formula)
{
    QVariantList cues;
    QVariantList timings;
    Reference first, previous;
    qint64 groupStart = 0, previousStart = 0, previousEnd = 0;
    /** Keeps split boundaries and their contained word intervals in the same time base. */
    const auto finishRange = [&](qint64 boundary) {
        auto cue = formula.isEmpty() ? fragment(first, previous.number, in + groupStart, in + boundary)
            : QVariantMap{{"formulaId", formula}, {"inUs", in + groupStart}, {"outUs", in + boundary}};
        QVariantList contained;
        for (const auto &entry : std::as_const(timings)) {
            auto word = entry.toMap();
            const auto end = qMin(word.value("endUs").toLongLong(), boundary - groupStart);
            if (end > word.value("startUs").toLongLong()) {
                word["endUs"] = end;
                contained.append(word);
            }
        }
        if (!contained.isEmpty()) cue.insert("words", contained);
        cues.append(cue);
        timings.clear();
    };
    for (const auto &value : words) {
        const auto word = value.toObject();
        const auto ref = reference(word.value("location"));
        const qint64 start = microseconds(word.value("start"));
        const qint64 end = microseconds(word.value("end"));
        if (!ref.number || (formula.isEmpty() && (!ref.surah || !ref.ayah))
            || start < previousStart || end < start || start >= out - in)
            return {};
        if (previous.number && (previous.surah != ref.surah || previous.ayah != ref.ayah
                                || previous.number + 1 != ref.number)) {
            const qint64 boundary = qMin(previousEnd, start);
            if (groupStart >= boundary)
                return {};
            finishRange(boundary);
            groupStart = start;
            first = ref;
        }
        if (!previous.number)
            first = ref;
        timings.append(timing(ref.number, start - groupStart, end - groupStart));
        previous = ref;
        previousStart = start;
        previousEnd = end;
    }
    finishRange(out - in);
    return cues;
}

/** Uses relative word timings for split ranges and pause boundaries for complete segments. */
QVariantList segmentCues(const QJsonObject &segment, qint64 in, qint64 out)
{
    QString formula = formulaId(segment.value("special_type").toString());
    if (formula.isEmpty())
        formula = formulaId(segment.value("ref_from").toString());
    const auto words = segment.value("words").toArray();
    if (!words.isEmpty()) {
        const auto ranges = timedRanges(words, in, out, formula);
        if (!ranges.isEmpty() || formula.isEmpty()) return ranges;
    }
    if (!formula.isEmpty())
        return {QVariantMap{{"formulaId", formula}, {"inUs", in}, {"outUs", out}}};
    const auto first = reference(segment.value("ref_from")), last = reference(segment.value("ref_to"));
    if (!first.surah || !first.ayah || first.surah != last.surah || first.ayah != last.ayah || last.number < first.number)
        return {};
    return {fragment(first, last.number, in, out)};
}
}

QVariantList CloudAlignment::cues(const QJsonObject &result)
{
    QVariantList cues;
    qint64 previousEnd = 0;
    const auto segments = result.value("segments").toArray();
    for (const auto &value : segments) {
        const auto segment = value.toObject();
        const qint64 in = microseconds(segment.value("time_from")), out = microseconds(segment.value("time_to"));
        if (in < previousEnd || out <= in)
            return {};
        if (segment.value("kind").toString() == "non_quran")
            continue;
        const auto ranges = segmentCues(segment, in, out);
        if (ranges.isEmpty())
            return {};
        const double confidence = segment.value("confidence").toDouble(-1);
        const bool coverageWarning = segment.value("has_missing_words").toBool()
            || segment.value("potentially_undersegmented").toBool();
        for (const auto &range : ranges) {
            auto cue = range.toMap();
            if (confidence >= 0 && confidence <= 1) cue.insert("confidence", confidence);
            if (coverageWarning) cue.insert("coverageWarning", true);
            cues.append(cue);
        }
        previousEnd = out;
    }
    return cues;
}
