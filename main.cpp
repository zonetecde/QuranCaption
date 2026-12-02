#include <QGuiApplication>
#include <QQmlApplicationEngine>

#include <cstdlib>

#ifndef NDEBUG
#include <QDir>
#include <QFileSystemWatcher>
#include <QTimer>
#include <QWindow>

#include <memory>

/** Watches local QML sources and swaps the preview after a successful reload. */
static int runLivePreview(QGuiApplication &application, const QDir &source)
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
        const QStringList watched = watcher.files();
        for (const QString &name : source.entryList(filters, QDir::Files)) {
            const QString path = source.absoluteFilePath(name);
            if (!watched.contains(path))
                watcher.addPath(path);
        }
    };

    /** Keeps the previous window available if the edited QML fails to load. */
    const auto refresh = [&] {
        watchSources();
        auto candidate = std::make_unique<QQmlApplicationEngine>();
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
    QGuiApplication application(argc, argv);
#ifndef NDEBUG
    const QString qmlDirectory = qEnvironmentVariable("QURANCAPTION_QML_DIR");
    if (!qmlDirectory.isEmpty())
        return runLivePreview(application, QDir(qmlDirectory));
#endif

    QQmlApplicationEngine engine;
    engine.loadFromModule("QuranCaption", "Main");

    if (engine.rootObjects().isEmpty())
        return EXIT_FAILURE;

    return application.exec();
}
