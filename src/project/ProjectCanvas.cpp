#include "ProjectStore.h"

#include <QSet>
#include <QSettings>

#include <numeric>
#include <utility>

namespace {

const QString answerPrefix = QStringLiteral("match-first-video/");

/** Finds the source format of the first placed video. */
QVariantMap firstVideoCanvas(const QVariantMap &project)
{
    QSet<QString> videoTracks;
    for (const QVariant &entry : project.value("tracks").toList()) {
        const auto track = entry.toMap();
        if (track.value("kind").toString() == "video")
            videoTracks.insert(track.value("id").toString());
    }
    QVariantMap first;
    for (const QVariant &entry : project.value("clips").toList()) {
        const auto clip = entry.toMap();
        if (videoTracks.contains(clip.value("trackId").toString())
            && (first.isEmpty() || clip.value("inUs").toLongLong() < first.value("inUs").toLongLong()))
            first = clip;
    }
    if (first.isEmpty())
        return {};

    for (const QVariant &entry : project.value("assets").toList()) {
        const auto asset = entry.toMap();
        if (asset.value("id") != first.value("assetId"))
            continue;
        for (const QVariant &item : asset.value("streams").toList()) {
            const auto stream = item.toMap();
            if (stream.value("index").toLongLong() == first.value("streamIndex").toLongLong())
                return stream.value("canvas").toMap();
        }
        return {};
    }
    return {};
}

}

QVariantMap ProjectStore::canvasOffer() const
{
    const QString id = m_currentProject.value("id").toString();
    if (id.isEmpty())
        return {};
    const auto source = firstVideoCanvas(m_currentProject);
    const int width = source.value("width").toInt();
    const int height = source.value("height").toInt();
    if (width <= 0 || height <= 0)
        return {};

    const auto current = m_currentProject.value("canvas").toMap();
    QVariantMap proposed = current;
    proposed["width"] = width;
    proposed["height"] = height;
    const int numerator = source.value("fpsNum").toInt();
    const int denominator = source.value("fpsDen").toInt();
    if (numerator > 0 && denominator > 0) {
        const int divisor = std::gcd(numerator, denominator);
        proposed["fpsNum"] = numerator / divisor;
        proposed["fpsDen"] = denominator / divisor;
    }
    if (proposed == current)
        return {};

    const QSettings settings(m_directory.filePath("editor-settings.ini"), QSettings::IniFormat);
    return settings.value(answerPrefix + id).toBool() ? QVariantMap{} : proposed;
}

bool ProjectStore::answerCanvasOffer(bool match)
{
    const auto proposed = canvasOffer();
    if (proposed.isEmpty())
        return false;
    const QString id = m_currentProject.value("id").toString();
    if (match) {
        auto updated = m_currentProject;
        updated["canvas"] = proposed;
        if (!commitEdit(std::move(updated)))
            return false;
    }

    QSettings settings(m_directory.filePath("editor-settings.ini"), QSettings::IniFormat);
    settings.setValue(answerPrefix + id, true);
    settings.sync();
    emit canvasOfferChanged();
    return settings.status() == QSettings::NoError;
}

bool ProjectStore::setCanvasBackground(const QColor &background)
{
    if (m_currentProject.isEmpty() || !background.isValid() || background.alpha() != 255)
        return false;
    auto canvas = m_currentProject.value("canvas").toMap();
    const QString rgb = background.name(QColor::HexRgb);
    if (canvas.value("background").toString() == rgb)
        return true;
    canvas["background"] = rgb;
    auto updated = m_currentProject;
    updated["canvas"] = canvas;
    return commitEdit(std::move(updated));
}
