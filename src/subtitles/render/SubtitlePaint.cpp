#include "SubtitleRender.h"

#include <QFont>
#include <QPainter>

namespace {

constexpr int captionFlags = Qt::AlignBottom | Qt::AlignHCenter | Qt::TextWordWrap;

}

void SubtitleRender::paint(QPainter &painter, const QRectF &canvas, const QStringList &captions)
{
    if (captions.isEmpty() || canvas.isEmpty())
        return;

    const int defaultSize = qMax(1, qRound(canvas.height() * 0.05));
    painter.save();
    painter.setRenderHint(QPainter::TextAntialiasing);
    painter.setClipRect(canvas, Qt::IntersectClip);
    painter.setPen(Qt::white);

    for (auto it = captions.crbegin(); it != captions.crend(); ++it) {
        QFont font;
        for (int size = defaultSize; size > 0; size = size * 4 / 5) {
            font.setPixelSize(size);
            painter.setFont(font);
            const qreal padding = size / 3.0;
            const qreal side = canvas.width() * 0.08 + padding;
            const qreal bottom = canvas.height() * 0.08 + padding;
            const QRectF area = canvas.adjusted(side, bottom, -side, -bottom);
            if (area.isEmpty())
                continue;
            const QRectF bounds = painter.boundingRect(area, captionFlags, *it);
            if (bounds.top() < area.top() && size > 1)
                continue;
            painter.fillRect(bounds.intersected(area).adjusted(-padding, -padding, padding, padding), QColor(0, 0, 0, 205));
            painter.drawText(area, captionFlags, *it);
            break;
        }
    }
    painter.restore();
}
