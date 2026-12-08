#pragma once

#include <QVariant>

class EditSession;

namespace ProjectData {

/** Checks whether the same playhead can split each selected or linked occurrence. */
bool canSplitClips(const EditSession &session, const QVariantList &selection, qint64 atUs);

/** Cuts the selected occurrences and creates new links between their right halves. */
bool splitClips(EditSession &session, const QVariantList &selection, qint64 atUs);

}
