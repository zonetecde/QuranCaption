#pragma once

#include "segmentation/AlignmentSettings.h"
#include <QTemporaryDir>
#include <atomic>

/** Owns the immutable input and temporary mix shared with the audio worker. */
struct AlignmentRun {
    QVariantMap snapshot;
    AlignmentSettings settings;
    QTemporaryDir directory;
    qint64 durationUs = 0;
    std::atomic_bool canceled{false};

    /** A tab switch can advance the revision while leaving every alignment input intact. */
    bool matchesInput(QVariantMap project) const
    {
        project.insert("revision", snapshot.value("revision"));
        if (snapshot.contains("segmentationMode"))
            project.insert("segmentationMode", snapshot.value("segmentationMode"));
        else
            project.remove("segmentationMode");
        return project == snapshot;
    }
};
