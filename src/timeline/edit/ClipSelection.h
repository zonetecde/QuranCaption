#pragma once

#include <QVariant>
#include <QSet>

namespace ProjectData {

/** Expands a selection into distinct clip indexes, starting with the gesture's clip. */
QList<qsizetype> editTargets(const QVariantMap &project, const QString &clipId, const QVariantList &selection = {});

/** Rejects an edit when a selected or linked occurrence belongs to a locked track. */
QList<qsizetype> editableTargets(const QVariantMap &project, const QString &clipId,
                                 const QVariantList &selection = {});

/** Expands an existing selection with the subtitles following its audio occurrences. */
QList<qsizetype> withBoundSubtitles(const QVariantList &clips, QList<qsizetype> targets);

/** Leaves cuts to the audio when both it and its subtitle are selected together. */
QList<qsizetype> independentCutTargets(const QVariantList &clips, QList<qsizetype> targets, bool keepAnchor = false);

/** Resolves the moving occurrences and rejects movement of a locked subtitle. */
QList<qsizetype> moveTargets(const QVariantMap &project, const QString &clipId, const QVariantList &selection);

}
