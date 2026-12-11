#pragma once

#include <QVariantMap>

/** Places an acquired excerpt and its reviewed timings in the same project transaction as the bin asset. */
namespace SourcePlacement {
/** Captures the timeline and chosen lane at pointer release while the asset downloads. */
struct Drop {
    QVariantMap project;
    QString trackId, newTrack;
};
/** Returns whether the provider row represents an image or a video. */
bool isVisual(const QVariantMap &source);
/** Projects the known visual stream through the ordinary bin planner before probing. */
QVariantMap previewDrop(QVariantMap project, const QVariantMap &source, qint64 atUs,
                        const QString &trackId, const QString &newTrack);
/** Places the probed visual and any audio after checking the captured timeline. */
QString placeDrop(QVariantMap &project, const QVariantMap &asset, const QVariantMap &source, qint64 atUs, const Drop &drop);
/** Offsets the provider's excerpt-relative cue intervals to the captured playhead. */
QVariantList cuesAt(const QVariantMap &source, qint64 atUs);
/** Annotates the private asset and optionally places the recording and approved cues. */
QString finish(QVariantMap &project, QVariantMap asset, const QVariantMap &source, qint64 atUs,
               const QStringList &approvedConflicts, const Drop &drop = {});
}
