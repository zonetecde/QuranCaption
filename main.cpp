#include <QGuiApplication>
#include <QQmlApplicationEngine>

#include <cstdlib>

/** Loads the main window and returns the application exit status. */
int main(int argc, char *argv[])
{
    QGuiApplication application(argc, argv);
    QQmlApplicationEngine engine;
    engine.loadFromModule("QuranCaption", "Main");

    if (engine.rootObjects().isEmpty())
        return EXIT_FAILURE;

    return application.exec();
}
