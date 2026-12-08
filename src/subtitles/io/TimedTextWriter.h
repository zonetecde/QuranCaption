#pragma once

#include <QVariant>

namespace TimedTextWriter {
/** Reports whether the timeline has a subtitle cue that can be exported. */
bool hasCues(const QVariantMap &project);
/** Formats ordered project cues as SubRip or WebVTT. */
QString subtitles(const QVariantMap &project, bool webVtt, QString &error);
/** Formats project markers as chapter timestamps and labels. */
QString chapters(const QVariantList &markers);
}
