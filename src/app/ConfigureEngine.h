#pragma once

class QQmlApplicationEngine;
class ProjectStore;
class MediaPreview;
class TimelineMedia;
class Mp4Export;

/** Injects editor services and installs native window integration on the current platform. */
void configureEngine(QQmlApplicationEngine &engine, ProjectStore &projects,
                     MediaPreview &preview, TimelineMedia &timelineMedia, Mp4Export &videoExport);
