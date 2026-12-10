#include "MediaPreview.h"
#include "export/OutputFile.h"
#include "subtitles/render/SubtitleRender.h"

#include <QFileInfo>
#include <QMediaPlayer>
#include <QVideoFrame>
#include <QVideoSink>

QVariant MediaPreview::captureFrame() const
{
    const auto canvas = m_project.value("canvas").toMap();
    const QSize size(canvas.value("width").toInt(), canvas.value("height").toInt());
    if (size.isEmpty() || size.width() > 4096 || size.height() > 4096)
        return {};

    const QImage picture = m_sink ? m_sink->videoFrame().toImage() : QImage{};
    if (m_videoPlayer && picture.isNull())
        return {};
    QImage frame(size, QImage::Format_RGB32);
    if (frame.isNull())
        return {};
    const QColor background(canvas.value("background", "#090b0d").toString());
    SubtitleRender::composeFrame(frame, picture, background, m_subtitleTexts);
    return QVariant::fromValue(frame);
}

QString MediaPreview::saveFrame(const QImage &image, const QUrl &destination) const
{
    const QString path = destination.toLocalFile();
    const bool validPng = destination.isLocalFile() && QFileInfo(path).suffix().compare("png", Qt::CaseInsensitive) == 0;
    if (image.isNull() || (!validPng && destination.scheme() != "content"))
        return qtTrId("editor.monitor.frameSaveError");
    const bool saved = OutputFile::write(destination, [&image](QIODevice &file) {
        return image.save(&file, "PNG");
    });
    return saved ? QString{} : qtTrId("editor.monitor.frameSaveError");
}
