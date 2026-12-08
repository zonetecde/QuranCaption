#pragma once

#include <QObject>

class ProjectStoreTest : public QObject
{
    Q_OBJECT

private slots:
    /** Adds a free-text subtitle to an older project, edits it and persists the revision. */
    void savesAndReopensFreeTextSubtitle();
    /** Reports two failures separately even when they have the same diagnostic. */
    void reportsRepeatedProjectErrors();
};
