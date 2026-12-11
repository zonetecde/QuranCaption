#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Adds or updates a free-text subtitle and returns its ID after saving. */
QString saveSubtitle(EditSession &session, const QString &clipId, const QString &text, qint64 inUs, qint64 outUs);

/** Returns the last end on the recitation track or the first caption track. */
qint64 subtitleAppendStart(const EditSession &session);

/** Plans the editor destination and any new caption lane for both preview and commit. */
QString subtitlePlacement(const QVariantMap &project, QVariantList &tracks, qint64 inUs, qint64 outUs,
                          const QString &requested, const QString &editing = {}, const QString &newTrackId = {});

/** Ends a new cue at the playhead, starting at the previous end or an explicit mark. */
QString appendSubtitleContent(EditSession &session, const QVariantMap &content, qint64 endUs, qint64 markedStartUs,
                              const QString &selectedTrackId = {});

/** Saves an existing or new text cue with validated content and timing. */
QString saveSubtitleContent(EditSession &session, const QString &clipId, const QVariantMap &content, qint64 inUs, qint64 outUs,
                            const QString &selectedTrackId = {}, bool bindAudio = false);

}
