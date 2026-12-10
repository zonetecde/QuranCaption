#pragma once

#include <QVariantMap>

/** Recognition and cue timing choices captured when starting one alignment. */
struct AlignmentSettings {
    QString model;
    QString device;
    QString token;
    int startEarlierMs, endLaterMs;
    bool keepVisible;

    /** Reads the dialog choices and bounds padding to the cloud API range. */
    static AlignmentSettings from(const QVariantMap &values, const QString &cloudToken = {});
    /** Applies local padding and extends cues across internal gaps when requested. */
    QVariantList timed(QVariantList cues, bool local, qint64 durationUs) const;
};
