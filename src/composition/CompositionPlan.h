#pragma once

#include <QColor>
#include <QList>
#include <QSize>
#include <QUrl>
#include <QVariant>

/** Supplies a private media source and the beginning of its visible interval. */
struct Mp4Source {
    QUrl url;
    qint64 inUs = 0;
    bool still = false;
};

/** Describes the picture and sound sources active in one project interval. */
struct Mp4Segment {
    qint64 inUs = 0;
    qint64 outUs = 0;
    Mp4Source picture;
    QList<Mp4Source> audio;
};

/** Owns the media and caption intervals on the export clock. */
struct CompositionPlan {
    QList<Mp4Segment> segments;
    QVariantList clips;
    QSize canvas;
    double fps = 0;
    qint64 durationUs = 0;
    QColor background;
};
