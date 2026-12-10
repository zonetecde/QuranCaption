#include "SubtitlePayload.h"
#include "project/storage/ManifestV1.h"

namespace ProjectData {

/** Checks the coordinates of a versioned Quran word range without loading its edition. */
bool validQuranFragment(const QJsonObject &content)
{
    const qint64 surah = manifestInteger(content.value("surah"));
    const qint64 ayah = manifestInteger(content.value("ayah"));
    const qint64 first = manifestInteger(content.value("firstWord"));
    const qint64 last = manifestInteger(content.value("lastWord"));
    return !content.value("reading").toString().isEmpty() && !content.value("corpusVersion").toString().isEmpty()
        && surah >= 1 && surah <= 114 && ayah >= 1 && ayah <= 286 && first >= 0 && last >= first;
}

bool validSubtitleSpacing(QHash<QString, QList<Span>> tracks)
{
    for (auto &spans : tracks) {
        std::sort(spans.begin(), spans.end());
        for (qsizetype index = 1; index < spans.size(); ++index) {
            if (spans[index].first < spans[index - 1].second)
                return false;
        }
    }
    return true;
}

bool validLanguage(const QString &tag)
{
    static const QRegularExpression language(QStringLiteral("\\A[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*\\z"));
    return language.match(tag).hasMatch();
}

bool fitsRecitationTrack(const QJsonObject &content, bool quranTrack)
{
    const auto kind = content.value("kind").toString();
    if (quranTrack || kind != "structuredTranscript")
        return isRecitationContent(kind) == quranTrack;
    const auto blocks = content.value("blocks").toArray();
    return std::none_of(blocks.begin(), blocks.end(), [](const QJsonValue &block) {
        return isRecitationContent(block.toObject().value("kind").toString());
    });
}

/** Checks observed word positions against the clip's reference and relative time interval. */
static bool validAlignment(const QJsonObject &clip, const QJsonObject &content)
{
    const auto score = clip.value("confidence");
    if (!score.isUndefined() && (!score.isDouble() || score.toDouble() < 0 || score.toDouble() > 1))
        return false;
    const auto issue = clip.value("reviewIssue");
    if (clip.contains("reviewed") && (!clip.value("reviewed").isBool() || issue.isUndefined()))
        return false;
    if (!issue.isUndefined() && issue != "lowConfidence" && issue != "missingWords" && issue != "unexpectedPassage")
        return false;
    const auto words = clip.value("words");
    if (words.isUndefined())
        return true;
    if (!words.isArray())
        return false;
    const bool fragment = content.value("kind") == "quranFragment";
    const bool recitation = fragment || content.value("kind") == "presetFormula";
    const qint64 duration = manifestInteger(clip.value("outUs")) - manifestInteger(clip.value("inUs"));
    qint64 previousStart = -1;
    for (const auto &entry : words.toArray()) {
        const auto word = entry.toObject();
        const qint64 start = manifestInteger(word.value("startUs")), end = manifestInteger(word.value("endUs"));
        const qint64 unit = manifestInteger(word.value("unit"));
        if (start < 0 || start < previousStart || end <= start || end > duration || (recitation && unit < 0)
            || (fragment && unit > content.value("lastWord").toInteger() - content.value("firstWord").toInteger()))
            return false;
        previousStart = start;
    }
    return true;
}

bool validSubtitle(const QJsonObject &clip)
{
    const auto content = clip.value("content").toObject();
    if (clip.contains("assetId") || clip.contains("streamIndex") || clip.contains("sourceInUs")
        || !validAlignment(clip, content))
        return false;

    const QString kind = content.value("kind").toString();
    if (kind == "quranFragment")
        return validQuranFragment(content);
    if (kind == "structuredTranscript") {
        const auto blocks = content.value("blocks").toArray();
        return !blocks.isEmpty() && std::all_of(blocks.cbegin(), blocks.cend(), [](const QJsonValue &entry) {
            const auto block = entry.toObject();
            const auto kind = block.value("kind").toString();
            if (kind == "quranFragment")
                return validQuranFragment(block);
            return (kind == "freeText" || kind == "quotation") && !block.value("text").toString().trimmed().isEmpty();
        });
    }
    if (kind == "presetFormula") {
        return !content.value("formulaId").toString().isEmpty()
            && manifestInteger(content.value("formulaVersion")) > 0;
    }

    const auto direction = content.value("direction");
    return kind == "freeText" && !content.value("text").toString().trimmed().isEmpty()
        && validLanguage(content.value("language").toString())
        && (direction.isUndefined() || direction == "auto" || direction == "ltr" || direction == "rtl");
}

}
