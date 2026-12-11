#include "RecitationLibrary.h"
#include <QDateTime>
#include <QDir>
#include <QFile>
#include <QJsonArray>
#include <QJsonDocument>
#include <QNetworkReply>
#include <QSaveFile>
#include <QStandardPaths>
#include <algorithm>
#include <utility>

namespace {
/** Maps provider-specific catalogs to the searchable recording fields used by the picker. */
QVariantList recordings(const QJsonObject &catalog, bool qua)
{
    QVariantList rows;
    for (const auto &value : catalog.value(qua ? "recitations" : "reciters").toArray()) {
        const auto row = value.toObject();
        const auto slug = row.value("slug").toString();
        auto chapters = row.value(qua ? "chapters" : "available_surahs").toArray();
        if (!qua) {
            for (const auto &chapter : row.value("stream_available_surahs").toArray())
                if (!chapters.contains(chapter)) chapters.append(chapter);
        }
        if (slug.isEmpty() || chapters.isEmpty()) continue;
        const auto author = qua ? row.value("reciter").toObject().value("name_en") : row.value("name_en");
        rows.append(QVariantMap{{"slug", slug}, {"label", qua ? row.value("label").toString() : author.toString()},
            {"author", author.toString()}, {"reading", row.value(qua ? "riwayah" : "rewayah").toString()},
            {"chapters", chapters.toVariantList()}, {"timed", row.value("timing_available_surahs").toArray().toVariantList()}});
    }
    return rows;
}
}

void RecitationLibrary::load(const QString &provider)
{
    cancel();
    m_provider = provider;
    m_error.clear();
    m_reciter.clear();
    m_recording.clear();
    m_reciters.clear();
    m_catalogKeys = provider == "QUA" ? QSet<QString>{"recitations", "audio-recitations"} : QSet<QString>{"listen"};
    for (const auto &key : std::as_const(m_catalogKeys))
        fetchCatalog(key);
    showCatalog();
}

void RecitationLibrary::showCatalog()
{
    if (!m_reciter.isEmpty()) return;
    QHash<QString, QVariantMap> merged;
    for (const auto &key : std::as_const(m_catalogKeys)) {
        const auto rows = m_catalogs.value(key).value("rows").toList();
        if (rows.isEmpty() && m_catalogJobs.intersects(m_catalogKeys)) {
            merged.clear();
            break;
        }
        for (const auto &entry : rows) {
            auto row = entry.toMap();
            const auto slug = row.value("slug").toString();
            const auto other = merged.value(slug);
            auto chapters = row.value("chapters").toList();
            auto timed = key == "recitations" ? chapters : row.value("timed").toList();
            for (const auto &chapter : other.value("chapters").toList())
                if (!chapters.contains(chapter)) chapters.append(chapter);
            if (timed.isEmpty()) timed = other.value("timed").toList();
            row["chapters"] = chapters;
            row["timed"] = row.value("reading").toString().startsWith("Hafs", Qt::CaseInsensitive) ? timed : QVariantList{};
            merged.insert(slug, row);
        }
    }
    m_reciters.clear();
    for (const auto &row : std::as_const(merged)) m_reciters.append(row);
    std::sort(m_reciters.begin(), m_reciters.end(), [](const QVariant &a, const QVariant &b) {
        return a.toMap().value("label").toString().localeAwareCompare(b.toMap().value("label").toString()) < 0;
    });
    emit catalogChanged();
    emit changed();
}

void RecitationLibrary::fetchCatalog(const QString &key)
{
    const bool qua = key != "listen";
    const QString directory = QStandardPaths::writableLocation(QStandardPaths::CacheLocation) + "/recitation-catalogs";
    const QString path = directory + "/" + key + ".json";
    if (!m_catalogs.contains(key)) {
        QFile file(path);
        if (file.open(QIODevice::ReadOnly))
            m_catalogs.insert(key, QJsonDocument::fromJson(file.readAll()).object().toVariantMap());
    }
    auto cached = m_catalogs.value(key);
    const qint64 ttl = key == "listen" ? 60 : (key == "audio-recitations" ? 7 : 1) * 86400;
    if (m_catalogJobs.contains(key) || (!cached.value("rows").toList().isEmpty()
        && QDateTime::currentSecsSinceEpoch() - cached.value("checked").toLongLong() < ttl)) return;

    const QString url = qua ? "https://qud-technologies-quranic-universal-aligner.hf.space/api/v1/" + key
                            : QStringLiteral("https://listen2quraan.pages.dev/api/v1/catalog.json");
    QNetworkRequest request{QUrl(url)};
    request.setTransferTimeout(60000);
    if (!cached.value("etag").toString().isEmpty())
        request.setRawHeader("If-None-Match", cached.value("etag").toByteArray());
    m_catalogJobs.insert(key);
    auto *reply = m_network.get(request);
    connect(reply, &QNetworkReply::finished, this, [this, key, qua, reply, path, directory, cached]() mutable {
        m_catalogJobs.remove(key);
        reply->deleteLater();
        const bool current = m_catalogKeys.contains(key);
        if (reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() != 304) {
            const auto rows = recordings(QJsonDocument::fromJson(reply->readAll()).object(), qua);
            if (reply->error() != QNetworkReply::NoError || rows.isEmpty()) {
                if (current) showCatalog();
                if (current && m_reciters.isEmpty() && !busy())
                    return fail(reply->error() == QNetworkReply::NoError ? qtTrId("recitations.unavailable")
                        : qtTrId("recitations.requestError").arg(reply->errorString()));
                return;
            }
            cached["rows"] = rows;
            cached["etag"] = QString::fromLatin1(reply->rawHeader("ETag"));
        }
        cached["checked"] = QDateTime::currentSecsSinceEpoch();
        m_catalogs.insert(key, cached);
        QDir().mkpath(directory);
        QSaveFile file(path);
        if (file.open(QIODevice::WriteOnly)) {
            const auto data = QJsonDocument::fromVariant(cached).toJson(QJsonDocument::Compact);
            if (file.write(data) == data.size()) file.commit();
        }
        if (current) showCatalog();
    });
}
