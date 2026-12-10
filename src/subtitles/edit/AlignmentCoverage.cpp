#include "AlignmentCoverage.h"
#include "subtitles/corpus/QuranCatalog.h"

#include <QSet>

namespace {
using Verse = QPair<int, int>;
using Coverage = QHash<Verse, QSet<int>>;
struct Passage {
    Verse verse;
    qsizetype begin, end; // Indices into the proposal, inclusive.
    bool outlier = false;
};

/** Returns the following verse, including across chapter boundaries. */
Verse nextVerse(Verse verse)
{
    return verse.second < QuranCatalog::ayahCount(verse.first)
        ? Verse{verse.first, verse.second + 1} : Verse{verse.first + 1, 1};
}

/** Keeps the structural warning when a clip also has a low model score. */
void mark(QVariantList &clips, qsizetype index, const QString &issue)
{
    auto clip = clips[index].toMap();
    clip["reviewIssue"] = issue;
    clips[index] = clip;
}

/** Returns whether the rest of the recording supplies every word in this interval. */
bool covers(const QSet<int> &seen, int first, int last)
{
    for (int word = first; word <= last; ++word)
        if (!seen.contains(word))
            return false;
    return true;
}

/** Tests the boundary between two different verses, allowing repetitions and coherent excerpts. */
bool missingAtBoundary(const QList<Passage> &runs, qsizetype i, const Coverage &coverage, int last, int first)
{
    const Verse from = runs[i - 1].verse, to = runs[i].verse;
    const int count = QuranCatalog::verseWords(from.first, from.second, QuranCatalog::historicalEdition).size();
    if (from == Verse{1, 7} && last + 1 == count && to.first != 1)
        return false;
    if (nextVerse(to) == from)
        return false;
    if (!covers(coverage.value(from), last + 1, count - 1) || !covers(coverage.value(to), 0, first - 1))
        return true;
    const Verse next = nextVerse(from);
    if (next == to)
        return false;
    const bool establishedBefore = i >= 2 && nextVerse(runs[i - 2].verse) == from;
    const bool establishedAfter = i + 1 < runs.size() && nextVerse(to) == runs[i + 1].verse;
    if (establishedBefore && establishedAfter && nextVerse(next) != to)
        return false;
    if (from.first != to.first || from.second >= to.second)
        return true;
    for (int verse = from.second + 1; verse < to.second; ++verse) {
        const auto seen = coverage.constFind({from.first, verse});
        if (seen == coverage.cend() || !covers(*seen, 0,
            QuranCatalog::verseWords(from.first, verse, QuranCatalog::historicalEdition).size() - 1))
            return true;
    }
    return false;
}

/** Reads the saved zero-based verse word index at one edge of a cue. */
int edge(const QVariant &clip, const QString &key)
{
    return clip.toMap().value("content").toMap().value(key).toInt();
}

/** Detects word omissions and isolated verse excursions within one recited passage. */
void checkPassage(QVariantList &clips, qsizetype begin, qsizetype end)
{
    QList<Passage> runs;
    Coverage coverage;
    for (auto i = begin; i < end; ++i) {
        const auto content = clips[i].toMap().value("content").toMap();
        const Verse verse{content.value("surah").toInt(), content.value("ayah").toInt()};
        if (runs.isEmpty() || runs.last().verse != verse)
            runs.append({verse, i, i});
        runs.last().end = i;
        auto &seen = coverage[verse];
        for (int w = content.value("firstWord").toInt(); w <= content.value("lastWord").toInt(); ++w)
            seen.insert(w);
    }
    for (qsizetype i = 1; i + 1 < runs.size(); ++i) {
        auto &run = runs[i];
        const auto before = runs[i - 1].verse, after = runs[i + 1].verse;
        if ((before == after || nextVerse(before) == after) && nextVerse(before) != run.verse
            && nextVerse(run.verse) != before && nextVerse(run.verse) != after) {
            run.outlier = true;
            for (auto j = run.begin; j <= run.end; ++j)
                mark(clips, j, "unexpectedPassage");
        }
    }
    for (qsizetype i = 0; i < runs.size(); ++i) {
        const auto &run = runs[i];
        if (run.outlier)
            continue;
        for (auto j = run.begin; j < run.end; ++j) {
            const int last = edge(clips[j], "lastWord"), first = edge(clips[j + 1], "firstWord");
            if (!covers(coverage[run.verse], last + 1, first - 1)) {
                mark(clips, j, "missingWords");
                mark(clips, j + 1, "missingWords");
            }
        }
        if (i == 0 || runs[i - 1].outlier)
            continue;
        const auto &prior = runs[i - 1];
        if (missingAtBoundary(runs, i, coverage, edge(clips[prior.end], "lastWord"), edge(clips[run.begin], "firstWord"))) {
            mark(clips, prior.end, "missingWords");
            mark(clips, run.begin, "missingWords");
        }
    }
}
}

void AlignmentCoverage::markIssues(QVariantList &clips)
{
    qsizetype begin = 0;
    for (qsizetype i = 0; i <= clips.size(); ++i) {
        if (i < clips.size() && clips[i].toMap().value("content").toMap().value("kind") == "quranFragment")
            continue;
        if (i > begin)
            checkPassage(clips, begin, i);
        begin = i + 1;
    }
}
