#pragma once

#include <QJsonObject>
#include <QNetworkAccessManager>
#include <QSet>
#include <QVariantMap>
#include <functional>

/** Browses QUA and Listen2Quran and prepares validated media sources independently of project editing. */
class RecitationLibrary final : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QVariantList reciters READ reciters NOTIFY catalogChanged)
    Q_PROPERTY(QVariantMap recording READ recording NOTIFY changed)
    Q_PROPERTY(bool busy READ busy NOTIFY changed)
    Q_PROPERTY(QString error READ error NOTIFY changed)
    Q_PROPERTY(QVariantList chapters READ chapters CONSTANT)
public:
    /** Creates the metadata client without making network requests. */
    explicit RecitationLibrary(QObject *parent = nullptr);
    /** Returns the current catalog in display order. */
    QVariantList reciters() const { return m_reciters; }
    /** Returns the currently available audio formats and timing capability. */
    QVariantMap recording() const { return m_recording; }
    /** Reports an in-flight metadata request. */
    bool busy() const { return m_reply || (m_reciters.isEmpty() && m_catalogJobs.intersects(m_catalogKeys)); }
    /** Returns the current provider or compatibility error. */
    QString error() const { return m_error; }
    /** Returns chapter names and verse counts from the embedded corpus. */
    QVariantList chapters() const;
    /** Loads all recordings, including the aligned and audio-only QUA catalogs. */
    Q_INVOKABLE void load(const QString &provider);
    /** Loads the selected chapter and verifies its optional provider word timings. */
    Q_INVOKABLE void select(const QVariantMap &reciter, int chapter, bool aligned);
    /** Resolves the selected recording and optional reviewed verse range. */
    Q_INVOKABLE void prepare(int first, int last, const QVariantMap &options);
    /** Discards outstanding work when leaving this form or project. */
    Q_INVOKABLE void cancel();
signals:
    void catalogChanged();
    void changed();
    void ready(const QVariantMap &source);
private:
    using Receiver = std::function<void(const QJsonObject &)>;
    /** Reads and conditionally revalidates one provider catalog. */
    void fetchCatalog(const QString &key);
    /** Combines the active catalogs and their chapter-level timing availability. */
    void showCatalog();
    /** Loads one JSON object, delivering it only while its selection is current. */
    void get(const QUrl &url, Receiver receive);
    /** Reports an invalid payload or unavailable recording without creating any project assets. */
    void fail(const QString &message);
    /** Loads recording-specific Listen2Quran metadata and optional text synchronization. */
    void selectListen(bool aligned);
    /** Verifies the published chapter's word timings before offering subtitles. */
    void selectQua(bool aligned);
    /** Resolves the QUA audio and optional prealigned timing envelope for the selected range. */
    void prepareQua(int first, int last, const QVariantMap &options);
    /** Publishes one fully prepared acquisition request with recording and range provenance. */
    void publish(QVariantMap source, const QString &format, int first, int last);

    QNetworkAccessManager m_network;
    QNetworkReply *m_reply = nullptr;
    QString m_provider, m_error;
    QVariantList m_reciters, m_cues;
    QVariantMap m_reciter, m_recording;
    int m_chapter = 0;
    QJsonObject m_quaChapter;
    QSet<QString> m_catalogKeys;
    QSet<QString> m_catalogJobs;
    QHash<QString, QVariantMap> m_catalogs;
    QHash<QString, QJsonObject> m_profiles;
};
