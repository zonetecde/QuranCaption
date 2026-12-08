#pragma once

#include <QVariant>
#include <QSet>

namespace ProjectData {

/** Lists the members of either an imported A/V pair or a manual group. */
QVariantList linkMembers(const QVariantMap &link);

/** Adds equivalent links for a complete set of copies to the destination links. */
QVariantList linksWithCopies(const QVariantList &originalLinks, const QHash<QString, QString> &copies,
                            QVariantList links);

/** Finds an occurrence's link in the manifest, or -1. */
qsizetype linkIndex(const QVariantList &links, const QString &clipId);

/** Removes the requested clips and their link memberships; assets stay in the bin. */
void eraseClips(QVariantMap &project, const QSet<QString> &removed);

}
