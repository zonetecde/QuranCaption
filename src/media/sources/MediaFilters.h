#pragma once

#include <QVariantMap>

/** Validates the persistent stock filters accepted by all three catalogues. */
namespace MediaFilters {
/** Accepts an explicit choice without resolving the canvas-relative Auto mode. */
inline bool accepts(const QString &key, const QVariant &value)
{
    if (key == "resolution")
        return QVariantList{0, 720, 1080, 2160}.contains(value) && value.metaType().id() != QMetaType::QString;
    static const QMap<QString, QStringList> choices{
        {"orientation", {"auto", "portrait", "landscape", "square", "all"}},
        {"duration", {"all", "short", "medium", "long"}}, {"type", {"video", "photo", "all"}}};
    return choices.value(key).contains(value.toString());
}
}
