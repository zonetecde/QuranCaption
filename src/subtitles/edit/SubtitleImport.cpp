#include "subtitles/edit/SubtitleImport.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "project/storage/SubtitlePayload.h"

namespace ProjectData {

bool importSubtitles(EditSession &session, const QVariantList &cues)
{
    if (session.currentProject().value("initialWorkflow").toString() == "recitation")
        return session.fail(qtTrId("editor.subtitle.recitationOnly"));
    if (session.currentProject().isEmpty() || cues.isEmpty())
        return session.fail(qtTrId("editor.subtitle.invalid"));

    auto project = session.currentProject();
    auto clips = project.value("clips").toList();
    const QString trackId = newId();
    QHash<QString, QList<Span>> subtitleSpans;
    auto &spans = subtitleSpans[trackId];
    for (const QVariant &entry : cues) {
        const auto cue = entry.toMap();
        bool validIn, validOut;
        const qint64 in = cue.value("inUs").toLongLong(&validIn);
        const qint64 out = cue.value("outUs").toLongLong(&validOut);
        const QString text = cue.value("text").toString();
        if (!validIn || !validOut || in < 0 || out <= in || out > maxJsonInteger || text.trimmed().isEmpty())
            return session.fail(qtTrId("editor.subtitle.invalid"));
        spans.append({in, out});
        const QVariantMap content{{"kind", "freeText"}, {"language", "und"}, {"text", text}};
        clips.append(QVariantMap{{"id", newId()}, {"trackId", trackId}, {"inUs", in}, {"outUs", out},
                                 {"content", content}});
    }
    if (!validSubtitleSpacing(std::move(subtitleSpans)))
        return session.fail(qtTrId("editor.subtitle.overlap"));
    auto tracks = project.value("tracks").toList();
    tracks.append(QVariantMap{{"id", trackId}, {"kind", "subtitle"}});
    project["tracks"] = std::move(tracks);
    project["clips"] = std::move(clips);
    return session.commitEdit(std::move(project));
}

}
