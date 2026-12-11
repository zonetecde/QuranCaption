#pragma once

#include "project/document/TimelineTypes.h"

#include <QHash>

namespace ProjectData {

struct AudioCut {
    ClipInterval original;
    QList<QVariantMap> pieces;
};
using AudioCuts = QHash<QString, AudioCut>;

/** Attaches new subtitles to the audio occurrence with the greatest time overlap, optionally restricting to the mix. */
void bindNewSubtitles(QVariantList &subtitles, const QVariantList &clips, const QVariantList &tracks,
                      bool enabledOnly = false);

/** Applies the surviving audio intervals to attached cues, preserving their word timings. */
bool applyAudioCuts(const QVariantMap &project, QVariantList &clips, const AudioCuts &cuts);

/** Resolves the audio selected directly or through one of its attached subtitles. */
QString boundAudioId(const QVariantMap &project, const QString &clipId);

/** Checks whether all subtitles attached to the selected occurrence can be detached. */
bool canUnbindSubtitles(const QVariantMap &project, const QString &clipId);

/** Finds the selected audio when at least one subtitle is free and the other bindings agree. */
QString subtitleBindingTarget(const QVariantMap &project, const QVariantList &selection);

}
