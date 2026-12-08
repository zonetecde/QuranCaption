#include "LivePreview.h"

#ifndef NDEBUG
#include "app/ConfigureEngine.h"

#include <QDir>
#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QWindow>

#include <QDirListing>
#include <QFileSystemWatcher>
#include <QTimer>

#include <memory>

/** Watches local QML sources and swaps the preview after a successful reload. */
int runLivePreview(QGuiApplication &application, const QDir &source, ProjectStore &projects,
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
