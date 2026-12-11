#pragma once

#include <QNetworkAccessManager>
#include <QPointer>
#include <QNetworkReply>

class UserSettings;

/** Tests and manages the credentials used by stock media and cloud alignment. */
class MediaCredentials : public QObject
{
    Q_OBJECT
    Q_PROPERTY(bool busy READ busy NOTIFY changed)
    Q_PROPERTY(QString error MEMBER m_error NOTIFY changed)
public:
    /** Stores accepted credentials in the user's shared preferences. */
    MediaCredentials(UserSettings &settings, QObject *parent) : QObject(parent), m_settings(settings) {}
    /** Reports whether the provider is checking the draft key. */
    bool busy() const { return !m_request.isNull(); }
    /** Checks access with the provider before replacing its saved credential. */
    Q_INVOKABLE void verify(const QString &provider, const QString &key);
    /** Removes the chosen credential from the shared user settings. */
    Q_INVOKABLE void remove(const QString &provider);
    /** Discards a pending verification when its editor closes. */
    Q_INVOKABLE void cancel();
signals:
    void changed();
    void saved();
private:
    /** Publishes success only after the credential change reaches disk. */
    void persist(const QString &provider, const QString &value);
    UserSettings &m_settings;
    QNetworkAccessManager m_network;
    QPointer<QNetworkReply> m_request;
    QString m_error;
};
