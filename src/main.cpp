#include "media/MediaPreview.h"
#include "export/Mp4Export.h"
#include "project/ProjectStore.h"
#include "subtitles/SubtitleFile.h"
#include "subtitles/SubtitleRender.h"
#include "media/TimelineMedia.h"

#include <QDir>
#include <QGuiApplication>
#include <QLocale>
#include <QQmlApplicationEngine>
#include <QQuickStyle>
#include <QStandardPaths>
#include <QTranslator>
#include <QWindow>

#include <cstdlib>

#ifdef Q_OS_WIN
#include <QAbstractNativeEventFilter>
#include <qt_windows.h>
#include <windowsx.h>

class WindowsTitleBar final : public QAbstractNativeEventFilter
{
public:
    /** Receives the native frame messages before the Windows platform plugin. */
    WindowsTitleBar()
    {
        QCoreApplication::instance()->installNativeEventFilter(this);
    }

    /** Recalculates the main window frame once Qt has created its native handle. */
    void attach(QWindow &window)
    {
        m_window = reinterpret_cast<HWND>(window.winId());
        m_topInset = 0;
        SetWindowPos(m_window, nullptr, 0, 0, 0, 0,
                     SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    }

    /** Lets the title bar paint the top frame while retaining its native resize target. */
    bool nativeEventFilter(const QByteArray &eventType, void *data, qintptr *result) override
    {
        if (eventType != "windows_generic_MSG")
            return false;
        const auto &message = *static_cast<const MSG *>(data);
        if (!m_window || message.hwnd != m_window)
            return false;
        if (message.message == WM_NCDESTROY)
            m_window = nullptr;
        if ((message.message != WM_NCCALCSIZE && message.message != WM_NCHITTEST)
            || IsZoomed(message.hwnd) || IsIconic(message.hwnd))
            return false;

        if (message.message == WM_NCCALCSIZE && message.wParam) {
            auto &client = reinterpret_cast<NCCALCSIZE_PARAMS *>(message.lParam)->rgrc[0];
            const LONG top = client.top;
            *result = DefWindowProcW(message.hwnd, message.message, message.wParam, message.lParam);
            m_topInset = client.top - top;
            client.top = top;
            return true;
        }

        if (message.message == WM_NCHITTEST && m_topInset > 0) {
            RECT frame{};
            const int y = GET_Y_LPARAM(message.lParam);
            if (GetWindowRect(message.hwnd, &frame) && y >= frame.top && y < frame.top + m_topInset) {
                const LRESULT hit = DefWindowProcW(message.hwnd, message.message, message.wParam, message.lParam);
                if (hit == HTCLIENT || hit == HTLEFT || hit == HTRIGHT) {
                    *result = hit == HTLEFT ? HTTOPLEFT : hit == HTRIGHT ? HTTOPRIGHT : HTTOP;
                    return true;
                }
            }
        }
        return false;
    }

private:
    HWND m_window = nullptr;
    LONG m_topInset = 0;
};
#endif

/** Supplies the project store and attaches the native frame to the loaded window. */
static void configureEngine(QQmlApplicationEngine &engine, ProjectStore &projects,
                            MediaPreview &preview, TimelineMedia &timelineMedia, Mp4Export &videoExport)
{
    engine.setInitialProperties({{"store", QVariant::fromValue(&projects)},
                                 {"preview", QVariant::fromValue(&preview)},
                                 {"timelineMedia", QVariant::fromValue(&timelineMedia)},
                                 {"videoExport", QVariant::fromValue(&videoExport)},
                                 {"subtitleFiles", QVariant::fromValue(new SubtitleFile(&engine))}});
    timelineMedia.installImageProvider(engine);
    SubtitleRender::installImageProvider(engine);
#ifdef Q_OS_WIN
    QObject::connect(&engine, &QQmlApplicationEngine::objectCreated, &engine, [](QObject *root) {
        if (auto *window = qobject_cast<QWindow *>(root)) {
            static WindowsTitleBar titleBar;
            titleBar.attach(*window);
        }
    });
#endif
}

#ifndef NDEBUG
#include <QDirListing>
#include <QFileSystemWatcher>
#include <QTimer>

#include <memory>

/** Watches local QML sources and swaps the preview after a successful reload. */
static int runLivePreview(QGuiApplication &application, const QDir &source, ProjectStore &projects,
                          MediaPreview &preview, TimelineMedia &timelineMedia, Mp4Export &videoExport)
{
    std::unique_ptr<QQmlApplicationEngine> engine;
    QFileSystemWatcher watcher;
    QTimer reload;
    reload.setInterval(150);
    reload.setSingleShot(true);
    watcher.addPath(source.absolutePath());

    /** Reattaches file watches after editors replace files during save. */
    const auto watchSources = [&] {
        const QStringList filters = {"*.qml", "*.js", "*.mjs", "qmldir"};
        const QStringList watched = watcher.files() + watcher.directories();
        QStringList paths;
        for (const auto &entry : QDirListing(source.absolutePath(), QDirListing::IteratorFlag::Recursive)) {
            if ((entry.isDir() || QDir::match(filters, entry.fileName())) && !watched.contains(entry.filePath()))
                paths.append(entry.filePath());
        }
        if (!paths.isEmpty())
            watcher.addPaths(paths);
    };

    /** Keeps the previous window available if the edited QML fails to load. */
    const auto refresh = [&] {
        watchSources();
        auto candidate = std::make_unique<QQmlApplicationEngine>();
        configureEngine(*candidate, projects, preview, timelineMedia, videoExport);
        candidate->load(QUrl::fromLocalFile(source.absoluteFilePath("Main.qml")));
        if (candidate->rootObjects().isEmpty())
            return;

        if (engine) {
            auto *previous = qobject_cast<QWindow *>(engine->rootObjects().constFirst());
            auto *current = qobject_cast<QWindow *>(candidate->rootObjects().constFirst());
            if (previous && current)
                current->setPosition(previous->position());
        }
        engine = std::move(candidate);
    };

    QObject::connect(&watcher, &QFileSystemWatcher::fileChanged, &reload, qOverload<>(&QTimer::start));
    QObject::connect(&watcher, &QFileSystemWatcher::directoryChanged, &reload, qOverload<>(&QTimer::start));
    QObject::connect(&reload, &QTimer::timeout, &application, refresh);
    refresh();
    if (!engine)
        return EXIT_FAILURE;

    return application.exec();
}
#endif

/** Loads the main window and returns the application exit status. */
int main(int argc, char *argv[])
{
#ifdef Q_OS_ANDROID
    // MediaCodec decoder surfaces cannot be mapped by Qt's CPU export compositor.
    qputenv("QT_FFMPEG_DECODING_HW_DEVICE_TYPES", "");
#endif
    QGuiApplication application(argc, argv);
    application.setApplicationName("QuranCaption");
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
