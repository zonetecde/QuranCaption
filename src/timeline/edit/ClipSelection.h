#pragma once

#include <QVariant>
#include <QSet>

namespace ProjectData {

/** Expands a selection into distinct clip indexes, starting with the gesture's clip. */
QList<qsizetype> editTargets(const QVariantMap &project, const QString &clipId, const QVariantList &selection = {});

/** Rejects an edit when a selected or linked occurrence belongs to a locked track. */
QList<qsizetype> editableTargets(const QVariantMap &project, const QString &clipId,
                                 const QVariantList &selection = {});

}
