#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

struct DropPlan;
/** Exposes the projected lanes and clips without changing the saved timeline. */
QVariantMap describeDrop(const DropPlan &plan);
/** Applies a planned drop to the caller's pending project transaction. */
bool applyDrop(QVariantMap &project, DropPlan plan);

/** Places the asset's primary streams at the timeline cursor. */
bool insertAsset(EditSession &session, const QString &assetId, qint64 atUs);

/** Projects a bin or clip drop, including any new destination lane, without saving. */
QVariantMap previewDrop(const EditSession &session, const QString &sourceId, bool fromBin, qint64 atUs,
                                      const QString &trackId, const QString &newTrack, const QVariantList &selection);

/** Commits the same drop projection as a single undoable timeline edit. */
bool dropOnTimeline(EditSession &session, const QString &sourceId, bool fromBin, qint64 atUs,
                                  const QString &trackId, const QString &newTrack, const QVariantList &selection);

/** Projects an overwrite move without changing the saved timeline. */
QVariantList previewMove(const EditSession &session, const QString &clipId, qint64 inUs, const QString &trackId);

/** Moves an occurrence and its linked companion, overwriting only the destination ranges. */
bool moveClip(EditSession &session, const QString &clipId, qint64 inUs, const QString &trackId);

}
