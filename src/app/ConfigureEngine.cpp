#include "app/ConfigureEngine.h"
#include "app/UserSettings.h"
#include "media/sources/MediaServices.h"
#include <QStandardPaths>
#include "segmentation/SegmentationJob.h"
#include "export/mp4/Mp4Export.h"
#include "media/preview/MediaPreview.h"
#include "media/thumbnails/TimelineMedia.h"
#include "subtitles/io/SubtitleFile.h"
#include "subtitles/render/SubtitleRender.h"
#include "ui/project/ProjectStore.h"

#include <QQmlApplicationEngine>

#ifdef Q_OS_WIN
#include "platform/windows/WindowsTitleBar.h"
#endif

/** Supplies the project store and attaches the native frame to the loaded window. */
void configureEngine(QQmlApplicationEngine &engine, ProjectStore &projects,
                            MediaPreview &preview, TimelineMedia &timelineMedia, Mp4Export &videoExport)
{
    auto *settings = new UserSettings(QStandardPaths::writableLocation(QStandardPaths::AppDataLocation) + "/preferences.json", &engine);
    engine.setInitialProperties({{"store", QVariant::fromValue(&projects)},
                                 {"userSettings", QVariant::fromValue(settings)},
                                 {"mediaSources", mediaServices(projects, *settings, &engine)},
                                 {"preview", QVariant::fromValue(&preview)},
                                 {"segmentation", QVariant::fromValue(new SegmentationJob(projects, *settings, &engine))},
                                 {"timelineMedia", QVariant::fromValue(&timelineMedia)},
                                 {"videoExport", QVariant::fromValue(&videoExport)},
                                 {"subtitleFiles", QVariant::fromValue(new SubtitleFile(&engine))}});
    timelineMedia.installImageProvider(engine);
    SubtitleRender::installImageProvider(engine);
#ifdef Q_OS_WIN
    installWindowsTitleBar(engine);
#endif
}
