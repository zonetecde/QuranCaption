#include "subtitles/edit/SubtitleTranslations.h"
#include "project/session/EditSession.h"
#include "project/document/TimelineQueries.h"
#include "project/storage/SubtitlePayload.h"

namespace ProjectData {

bool setSubtitleTranslation(EditSession &session, const QString &clipId, const QString &language, const QString &text)
{
    auto project = session.currentProject();
    auto clips = project.value("clips").toList();
    const qsizetype index = indexOfId(clips, clipId);
    auto clip = clips.value(index).toMap();
    const QString tag = language.trimmed().toLower();
    if (clip.value("content").toMap().isEmpty() || !validLanguage(tag))
        return session.fail(qtTrId("editor.subtitle.invalidTranslation"));
    if (isLocked(project.value("tracks").toList(), clip.value("trackId").toString()))
        return session.fail(qtTrId("editor.timeline.trackLocked"));

    auto translations = clip.value("translations").toList();
    const auto found = std::find_if(translations.begin(), translations.end(), [&tag](const QVariant &entry) {
        const auto translation = entry.toMap();
        return translation.value("kind").toString() == "freeText"
            && translation.value("language").toString().compare(tag, Qt::CaseInsensitive) == 0;
    });
    const QString trimmed = text.trimmed();
    if (trimmed.isEmpty()) {
        if (found == translations.end())
            return true;
        translations.erase(found);
    } else if (found == translations.end()) {
        translations.append(QVariantMap{{"kind", "freeText"}, {"language", tag}, {"text", trimmed}});
    } else {
        auto translation = found->toMap();
        translation["text"] = trimmed;
        *found = translation;
    }

    if (translations.isEmpty())
        clip.remove("translations");
    else
        clip["translations"] = std::move(translations);
    clips[index] = clip;
    project["clips"] = std::move(clips);
    return session.commitEdit(std::move(project));
}

}
