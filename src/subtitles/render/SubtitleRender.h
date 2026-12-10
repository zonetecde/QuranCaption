#pragma once

#include <QStringList>
#include <QUrl>
#include <QVariant>

class QColor;
class QImage;
class QPainter;
class QQmlEngine;
class QRectF;

namespace SubtitleRender {

/** Returns captions on enabled subtitle tracks, from the bottom track to the top. */
QVariantList clipsInTrackOrder(const QVariantList &tracks, const QVariantList &clips);

/** Returns the visible captions at a project time, from the top track to the bottom. */
QStringList textsAt(const QVariantList &clips, qint64 positionUs);

/** Draws each caption at its own bottom-center anchor, with the top track in front. */
void paint(QPainter &painter, const QRectF &canvas, const QStringList &captions);

/** Composes a picture and caption stack on the provided project canvas. */
void composeFrame(QImage &canvas, const QImage &picture, const QColor &background, const QStringList &captions);

/** Identifies the caption stack passed to the monitor's image provider. */
QUrl previewSource(const QStringList &captions);

/** Exposes the reference raster to an editor window or a hot-reload instance. */
void installImageProvider(QQmlEngine &engine);

}
