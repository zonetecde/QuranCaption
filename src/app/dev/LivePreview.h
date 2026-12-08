#pragma once

class QDir;
class QGuiApplication;
class ProjectStore;
class MediaPreview;
class TimelineMedia;
class Mp4Export;

/** Loads QML sources from disk and replaces the live window after a successful reload. */
int runLivePreview(QGuiApplication &application, const QDir &source, ProjectStore &projects,
                   MediaPreview &preview, TimelineMedia &timelineMedia, Mp4Export &videoExport);
