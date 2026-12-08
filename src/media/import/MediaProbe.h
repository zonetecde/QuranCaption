#pragma once

#include <QVariant>

class QMediaPlayer;

/** Returns the seekable primary tracks, excluding an incomplete or failed probe. */
QVariantList primaryMediaStreams(const QMediaPlayer &probe, bool loaded);
