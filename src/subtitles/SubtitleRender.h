#pragma once

#include <QString>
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

/** Returns the top caption visible at a project time from an ordered list. */
QString textAt(const QVariantList &clips, qint64 positionUs);

/** Draws the caption in project-canvas coordinates. */
void paint(QPainter &painter, const QRectF &canvas, const QString &text);

/** Composes a picture and caption on the provided project canvas. */
void composeFrame(QImage &canvas, const QImage &picture, const QColor &background, const QString &text);

/** Identifies the caption raster passed to the monitor's image provider. */
QUrl previewSource(const QString &text);

/** Exposes the reference raster to an editor window or a hot-reload instance. */
void installImageProvider(QQmlEngine &engine);

}
