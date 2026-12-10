#include "app/ConfigureEngine.h"
#include "app/dev/LivePreview.h"
#include "export/mp4/Mp4Export.h"
#include "media/preview/MediaPreview.h"
#include "media/thumbnails/TimelineMedia.h"
#include "ui/project/ProjectStore.h"

#include <QDir>
#include <QFontDatabase>
#include <QGuiApplication>
#include <QLocale>
#include <QQmlApplicationEngine>
#include <QQuickStyle>
#include <QStandardPaths>
#include <QTranslator>

#include <cstdlib>

/** Loads the main window and returns the application exit status. */
int main(int argc, char *argv[])
{
#ifdef Q_OS_ANDROID
    // Load the OpenSSL libraries shipped with the Android package.
    qputenv("ANDROID_OPENSSL_SUFFIX", "_python");
    // MediaCodec decoder surfaces cannot be mapped by Qt's CPU export compositor.
    qputenv("QT_FFMPEG_DECODING_HW_DEVICE_TYPES", "");
#endif
    QGuiApplication application(argc, argv);
    application.setApplicationName("QuranCaption");
    if (QFontDatabase::addApplicationFont(":/QuranCaption/assets/ui/Inter.ttf") >= 0) {
        auto font = application.font();
        font.setFamily(QStringLiteral("Inter"));
        application.setFont(font);
    }
    QQuickStyle::setStyle("Basic");

    QTranslator english;
    if (!english.load(":/i18n/QuranCaption_en.qm") || !application.installTranslator(&english)) {
        qCritical("Could not load the English UI catalog.");
        return EXIT_FAILURE;
    }

    // Install the explicit language last so missing translations fall back to English.
    QTranslator localized;
    const QString language = qEnvironmentVariable("QURANCAPTION_UI_LANGUAGE");
    if (!language.isEmpty() && localized.load(QLocale(language), "QuranCaption", "_", ":/i18n"))
        application.installTranslator(&localized);

    const QDir appData(QStandardPaths::writableLocation(QStandardPaths::AppDataLocation));
    ProjectStore projects(appData.filePath("projects"));
    MediaPreview preview(projects);
    TimelineMedia timelineMedia(projects);
    Mp4Export videoExport(projects);
    QQmlEngine::setObjectOwnership(&projects, QQmlEngine::CppOwnership);
    QQmlEngine::setObjectOwnership(&preview, QQmlEngine::CppOwnership);
    QQmlEngine::setObjectOwnership(&timelineMedia, QQmlEngine::CppOwnership);
    QQmlEngine::setObjectOwnership(&videoExport, QQmlEngine::CppOwnership);

#ifndef NDEBUG
    const QString qmlDirectory = qEnvironmentVariable("QURANCAPTION_QML_DIR");
    if (!qmlDirectory.isEmpty())
        return runLivePreview(application, QDir(qmlDirectory), projects, preview, timelineMedia, videoExport);
#endif

    QQmlApplicationEngine engine;
    configureEngine(engine, projects, preview, timelineMedia, videoExport);
    engine.loadFromModule("QuranCaption", "Main");

    if (engine.rootObjects().isEmpty())
        return EXIT_FAILURE;

    return application.exec();
}
