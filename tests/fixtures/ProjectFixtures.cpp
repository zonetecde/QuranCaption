#include "ProjectFixtures.h"

namespace ProjectFixtures {
QJsonObject minimalManifest()
{
    return {
        {"schemaVersion", 1}, {"id", fixtureId}, {"revision", 0}, {"title", "Existing project"},
        {"initialWorkflow", "captionVideo"},
        {"canvas", QJsonObject{{"width", 720}, {"height", 1280}, {"fpsNum", 30}, {"fpsDen", 1}}},
        {"assets", QJsonArray{}}, {"tracks", QJsonArray{}}, {"clips", QJsonArray{}},
    };
}

QJsonObject mediaManifest()
{
    auto fixture = minimalManifest();
    const QJsonArray streams{
        QJsonObject{{"index", 0}, {"kind", "video"}, {"durationUs", 8000000}},
        QJsonObject{{"index", 1}, {"kind", "audio"}, {"durationUs", 8000000}},
    };
    fixture["assets"] = QJsonArray{QJsonObject{
        {"id", assetId}, {"path", "assets/" + assetId + ".mp4"},
        {"sha256", QString(64, 'a')}, {"streams", streams},
    }};
    return fixture;
}

QString writeManifest(const QTemporaryDir &directory, const QByteArray &contents)
{
    QDir projects(directory.path());
    if (!projects.mkdir(fixtureId))
        return {};
    QFile pending(projects.filePath(fixtureId + "/project.pending"));
    if (!pending.open(QIODevice::WriteOnly) || pending.write("{") != 1)
        return {};

    QFile manifest(projects.filePath(fixtureId + "/project.json"));
    if (!manifest.open(QIODevice::WriteOnly) || manifest.write(contents) != contents.size())
        return {};
    return manifest.fileName();
}

QString saveSubtitle(ProjectStore &store, const QString &id, const QString &text, qint64 in, qint64 out)
{
    QString savedId;
    QMetaObject::invokeMethod(&store, "saveSubtitle", Q_RETURN_ARG(QString, savedId),
                              Q_ARG(QString, id), Q_ARG(QString, text), Q_ARG(qint64, in), Q_ARG(qint64, out));
    return savedId;
}

}
