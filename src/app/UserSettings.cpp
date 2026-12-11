#include "UserSettings.h"

#include <QDir>
#include <QFileInfo>
#include <QJsonDocument>
#include <QLockFile>
#include <QSaveFile>

namespace {
/** Reads an existing JSON object or starts with empty settings on first use. */
bool readSettings(const QString &path, QJsonObject &data)
{
    QFile file(path);
    if (!file.exists()) {
        data = {};
        return true;
    }
    if (!file.open(QIODevice::ReadOnly))
        return false;
    const auto json = QJsonDocument::fromJson(file.readAll());
    if (file.error() != QFileDevice::NoError || !json.isObject())
        return false;
    data = json.object();
    return true;
}
}

UserSettings::UserSettings(const QString &path, QObject *parent)
    : QObject(parent), m_path(path), m_readable(readSettings(path, m_data))
{
    if (m_data.value("subtitleEditor").toObject().contains("segmentationMode"))
        update("subtitleEditor", "segmentationMode", QJsonValue::Undefined);
}

QVariantMap UserSettings::readingOptions() const
{
    return m_data.value("subtitleEditor").toObject().toVariantMap();
}

bool UserSettings::setReadingOption(const QString &key, const QVariant &value)
{
    if (key != "rate" && key != "translation" && key != "transliteration")
        return false;
    if (!update("subtitleEditor", key, QJsonValue::fromVariant(value)))
        return false;
    emit readingOptionsChanged();
    return true;
}

QString UserSettings::cloudToken() const { return m_data.value("huggingFaceToken").toString(); }

bool UserSettings::saveCloudToken(const QString &value)
{
    if (!update({}, "huggingFaceToken", value.isEmpty() ? QJsonValue(QJsonValue::Undefined) : QJsonValue(value)))
        return false;
    emit cloudTokenChanged();
    return true;
}

QString UserSettings::mediaKey(const QString &provider) const
{
    return m_data.value("mediaSources").toObject().value(provider.toLower()).toString();
}

bool UserSettings::hasMediaKey(const QString &provider) const { return !mediaKey(provider).isEmpty(); }

bool UserSettings::saveMediaKey(const QString &provider, const QString &value)
{
    const auto id = provider.toLower();
    const auto key = value.trimmed();
    if ((id != "pexels" && id != "pixabay")
        || !update("mediaSources", id, key.isEmpty() ? QJsonValue(QJsonValue::Undefined) : QJsonValue(key)))
        return false;
    emit mediaKeysChanged();
    return true;
}

bool UserSettings::update(const QString &group, const QString &key, const QJsonValue &value)
{
    if (!QDir().mkpath(QFileInfo(m_path).absolutePath()))
        return false;
    QLockFile lock(m_path + ".lock");
    QJsonObject data;
    if (!lock.tryLock(500) || !readSettings(m_path, data))
        return false;
    if (group.isEmpty())
        data.insert(key, value);
    else {
        auto object = data.value(group).toObject();
        object.insert(key, value);
        if (object.isEmpty())
            data.remove(group);
        else
            data.insert(group, object);
    }
    const auto bytes = QJsonDocument(data).toJson();
    QSaveFile file(m_path);
    if (!file.open(QIODevice::WriteOnly) || !file.setPermissions(QFile::ReadOwner | QFile::WriteOwner)
        || file.write(bytes) != bytes.size() || !file.commit())
        return false;
    m_data = data;
    m_readable = true;
    return true;
}
