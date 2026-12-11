#include "subtitles/edit/AlignmentProposal.h"
#include "subtitles/edit/AlignmentCoverage.h"
#include "project/document/TimelineQueries.h"
#include "project/session/EditSession.h"
#include "project/storage/ManifestV1.h"
#include "project/storage/SubtitlePayload.h"
#include "subtitles/corpus/QuranCatalog.h"
#include "subtitles/corpus/QuranText.h"
#include "timeline/edit/ClipLinks.h"
#include "timeline/edit/ClipSelection.h"
#include "timeline/edit/SubtitleAudio.h"

#include <QMultiMap>

/** Resolves only canonical references that the editor can display and persist. */
static QVariantMap cueContent(const QVariantMap &cue)
{
    if (cue.contains("formulaId"))
        return {{"kind", "presetFormula"}, {"formulaVersion", 1}, {"formulaId", cue.value("formulaId")}};
    QVariantMap content{{"kind", "quranFragment"}, {"reading", QuranCatalog::reading},
                        {"corpusVersion", QuranCatalog::historicalEdition}};
    for (const auto key : {"surah", "ayah", "firstWord", "lastWord"}) {
        content.insert(key, cue.value(key));
    }
    return content;
}

/** Converts provider word numbers into zero-based units within the saved fragment. */
static QVariantList clipWords(const QVariantMap &cue)
{
    QVariantList result;
    for (const auto &entry : cue.value("words").toList()) {
        const auto word = entry.toMap();
        const qint64 index = ProjectData::manifestInteger(QJsonValue::fromVariant(word.value("word")));
        result.append(QVariantMap{{"unit", index - 1 - cue.value("firstWord").toInt()},
                                  {"startUs", word.value("startUs")}, {"endUs", word.value("endUs")}});
    }
    return result;
}

AlignmentProposal AlignmentProposal::prepare(const QVariantMap &project, const QVariantList &cues, QString &error)
{
    error.clear();
    const QString trackId = project.value("quranTrackId").toString();
    const auto tracks = project.value("tracks").toList();
    if (trackId.isEmpty() || ProjectData::isLocked(tracks, trackId)) {
        error = qtTrId("editor.subtitle.quranTrackUnavailable");
        return {};
    }
    if (cues.isEmpty()) {
        error = qtTrId("segmentation.empty");
        return {};
    }

    AlignmentProposal proposal{project.value("id").toString(), project.value("revision").toLongLong(), {}, {}};
    QMultiMap<qint64, QVariantMap> occupied;
    for (const auto &entry : project.value("clips").toList()) {
        const auto clip = entry.toMap();
        if (clip.value("trackId").toString() == trackId)
            occupied.insert(clip.value("inUs").toLongLong(), clip);
    }
    auto existing = occupied.cbegin();
    qint64 lastEnd = 0;
    for (const auto &entry : cues) {
        const auto cue = entry.toMap();
        const qint64 start = ProjectData::manifestInteger(QJsonValue::fromVariant(cue.value("inUs")));
        const qint64 end = ProjectData::manifestInteger(QJsonValue::fromVariant(cue.value("outUs")));
        const auto content = cueContent(cue);
        QVariantMap clip{{"id", ProjectData::newId()}, {"trackId", trackId},
                         {"inUs", start}, {"outUs", end}, {"content", content}};
        if (cue.contains("words"))
            clip.insert("words", clipWords(cue));
        if (cue.contains("confidence"))
            clip.insert("confidence", cue.value("confidence"));
        if (cue.value("coverageWarning").toBool())
            clip.insert("reviewIssue", "missingWords");
        else if (clip.contains("confidence") && clip.value("confidence").toDouble() <= 0.75)
            clip.insert("reviewIssue", "lowConfidence");
        if (start < lastEnd || end <= start || !ProjectData::validSubtitle(QJsonObject::fromVariantMap(clip))
            || QuranText::resolve(content).isEmpty()) {
            error = qtTrId("editor.subtitle.invalid");
            return {};
        }
        while (existing != occupied.cend() && existing->value("outUs").toLongLong() <= start)
            ++existing;
        for (auto hit = existing; hit != occupied.cend() && hit.key() < end; ++hit)
            proposal.conflicts.insert(hit->value("id").toString());
        proposal.clips.append(clip);
        lastEnd = end;
    }
    AlignmentCoverage::markIssues(proposal.clips);
    ProjectData::bindNewSubtitles(proposal.clips, project.value("clips").toList(), tracks, true);
    return proposal;
}

bool AlignmentProposal::apply(EditSession &session, bool replaceConflicts) const
{
    auto project = session.currentProject();
    if (clips.isEmpty() || project.value("id").toString() != projectId || project.value("revision").toLongLong() != revision)
        return session.fail(qtTrId("segmentation.stale"));
    if (!conflicts.isEmpty() && !replaceConflicts)
        return session.fail(qtTrId("editor.subtitle.quranTrackUnavailable"));
    if (!conflicts.isEmpty()) {
        QVariantList selection;
        for (const auto &id : conflicts)
            selection.append(id);
        if (ProjectData::editableTargets(project, selection.first().toString(), selection).isEmpty())
            return session.fail(qtTrId("editor.timeline.trackLocked"));
        if (!ProjectData::eraseClips(project, conflicts))
            return session.fail(qtTrId("editor.timeline.trackLocked"));
    }
    project["clips"] = project.value("clips").toList() + clips;
    project["segmentationMode"] = "manual";
    return session.commitEdit(std::move(project));
}
