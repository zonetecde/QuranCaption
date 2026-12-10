#pragma once

#include <QObject>
#include <QJsonObject>
#include <QVariantMap>

/** Owns the settings shared by all projects for the current application user. */
class UserSettings : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QVariantMap readingOptions READ readingOptions NOTIFY readingOptionsChanged)
public:
    /** Reads preferences from the given user settings file. */
    explicit UserSettings(const QString &path, QObject *parent = nullptr);
    /** Returns the shared subtitle editor options. */
    QVariantMap readingOptions() const;
    /** Persists one reading preference while preserving other settings. */
    Q_INVOKABLE bool setReadingOption(const QString &key, const QVariant &value);
    /** Returns the configured cloud credential for native segmentation requests. */
    QString cloudToken() const;
    /** Replaces the cloud credential after a successful disk write. */
    bool saveCloudToken(const QString &value);
    /** Reports whether the settings document could be read. */
    bool readable() const { return m_readable; }

signals:
    /** Refreshes editor controls after a preference changes. */
    void readingOptionsChanged();

private:
    /** Updates a field atomically after reloading the latest settings under a file lock. */
    bool update(const QString &group, const QString &key, const QJsonValue &value);
    QString m_path;
    QJsonObject m_data;
    bool m_readable;
};
