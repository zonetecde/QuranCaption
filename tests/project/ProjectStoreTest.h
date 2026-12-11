#pragma once

#include <QObject>

class ProjectStoreTest : public QObject
{
    Q_OBJECT

private slots:
    /** Preserves placed clips on relocation and restores the entire bin removal through history. */
    void managesBinAsset();
    /** Keeps segmentation tab state out of account preferences when reopening the editor. */
    void excludesSegmentationModeFromUserPreferences();
    /** Keeps tab navigation from invalidating the timeline while persisting it with the project. */
    void segmentationTabKeepsEditorSnapshot();
    /** Adds a free-text subtitle to an older project, edits it and persists the revision. */
    void savesAndReopensFreeTextSubtitle();
    /** Reports two failures separately even when they have the same diagnostic. */
    void reportsRepeatedProjectErrors();
};
