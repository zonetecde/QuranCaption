#pragma once

#include "project/document/TimelineTypes.h"

namespace ProjectData {

/** Adjusts a media interval and rebases its source position when the start moves. */
QVariantMap retimeMediaClip(QVariantMap clip, ClipInterval interval);
/** Returns the retained part of a media or subtitle clip, with source or word times rebased. */
QVariantMap sliceClip(QVariantMap clip, ClipInterval interval);
/** Retains observed times for words that still belong to a manually corrected subtitle. */
void reviewSubtitleContent(QVariantMap &clip, const QVariantMap &content);

}
