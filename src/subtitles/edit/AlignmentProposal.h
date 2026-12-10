#pragma once

#include <QVariantMap>
#include <QSet>

class EditSession;

/** A reviewed batch belongs to the exact project revision used for its audio mix. */
struct AlignmentProposal {
    QString projectId;
    qint64 revision = -1;
    QVariantList clips;
    QSet<QString> conflicts;

    /** Resolves provider references and validates placement without modifying the project. */
    static AlignmentProposal prepare(const QVariantMap &project, const QVariantList &cues, QString &error);
    /** Adds the full proposal as one undoable edit if its snapshot is still current. */
    bool apply(EditSession &session, bool replaceConflicts) const;
};
