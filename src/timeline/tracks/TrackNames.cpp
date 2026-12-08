#include "TrackNames.h"

namespace ProjectData {

QVariantMap timelineTrackNames(const QVariantList &tracks)
{
    QVariantMap names;
    QSet<QString> used;
    for (const auto &entry : tracks) {
        const auto track = entry.toMap();
        const QString custom = track.value("name").toString().trimmed();
        if (!custom.isEmpty()) {
            names.insert(track.value("id").toString(), custom);
            used.insert(custom.toCaseFolded());
        }
    }

    QHash<QString, int> trackNumbers;
    for (const auto &entry : tracks) {
        const auto track = entry.toMap();
        const QString id = track.value("id").toString();
        const QString kind = track.value("kind").toString();
        int &number = trackNumbers[kind];
        ++number;
        if (names.contains(id))
            continue;
        QString pattern = kind == "video" ? qtTrId("editor.timeline.videoNumbered")
            : kind == "audio" ? qtTrId("editor.timeline.audioNumbered") : qtTrId("editor.timeline.subtitles");
        QString name = kind == "subtitle" && number == 1 ? pattern : QString{};
        if (!pattern.contains("%1"))
            pattern += " %1";
        if (name.isEmpty())
            name = pattern.arg(number);
        while (used.contains(name.toCaseFolded()))
            name = pattern.arg(++number);
        names.insert(id, name);
        used.insert(name.toCaseFolded());
    }
    return names;
}

}
