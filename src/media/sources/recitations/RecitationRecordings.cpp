#include "RecitationLibrary.h"
#include "RecitationTimings.h"
#include "subtitles/corpus/QuranCatalog.h"
#include <QJsonArray>
#include <QUrlQuery>

void RecitationLibrary::selectListen(bool aligned)
{
    const auto slug = m_reciter.value("slug").toString();
    const auto inspect = [this, slug, aligned](const QJsonObject &profile) {
        if (profile.value("slug").toString() != slug) return fail(qtTrId("recitations.unavailable"));
        m_profiles.insert(slug, profile);
        for (const auto &entry : profile.value("audio_files").toArray()) {
            const auto recording = entry.toObject();
            if (recording.value("surah").toInt() != m_chapter) continue;
            const auto url = recording.value("url").toString();
            const auto master = recording.value("master_url").toString();
            const bool m4a = profile.value("stream_format") == "m4a"
                && profile.value("stream_available_surahs").toArray().contains(m_chapter) && QUrl(url).scheme() == "https";
            const bool flac = QUrl(master).scheme() == "https";
            if (!m4a && !flac) break;
            m_recording = {{"audio", true}, {"url", url}, {"master", master}, {"m4a", m4a}, {"flac", flac}, {"timed", false}};
            if (!aligned || !m_reciter.value("timed").toList().contains(m_chapter)
                || !profile.value("rewayah").toString().startsWith("Hafs", Qt::CaseInsensitive)
                || recording.value("timing_url").toString().isEmpty()) return;
            get(QUrl(recording.value("timing_url").toString()), [this](const QJsonObject &timing) {
                const auto textUrl = QStringLiteral("https://listen2quraan.pages.dev/api/v1/text/%1.json").arg(m_chapter);
                get(QUrl(textUrl), [this, timing](const QJsonObject &text) {
                    m_cues = RecitationTimings::listen(timing, text, m_chapter);
                    if (m_cues.isEmpty()) return fail(qtTrId("recitations.incompatible"));
                    m_recording["timingProvider"] = timing.value("provider").toString();
                    m_recording["timed"] = true;
                });
            });
            return;
        }
        fail(qtTrId("recitations.unavailable"));
    };
    if (m_profiles.contains(slug)) {
        inspect(m_profiles.value(slug));
        emit changed();
    } else {
        get(QUrl("https://listen2quraan.pages.dev/api/v1/reciters/" + slug + ".json"), inspect);
    }
}

void RecitationLibrary::prepare(int first, int last, const QVariantMap &options)
{
    if (busy() || !m_recording.value("audio").toBool()) return;
    const bool timed = options.value("timed").toBool();
    if (timed && !m_recording.value("timed").toBool()) return fail(qtTrId("recitations.noTiming"));
    if (!timed) {
        first = 1;
        last = QuranCatalog::ayahCount(m_chapter);
    }
    m_error.clear();
    if (m_provider == "QUA") return prepareQua(first, last, options);
    const bool flac = m_recording.value("flac").toBool() && (!m_recording.value("m4a").toBool() || options.value("flac").toBool());
    QVariantMap source;
    if (timed) {
        source = RecitationTimings::excerpt(m_cues, m_chapter, first, last, options);
        if (source.isEmpty()) return fail(qtTrId("recitations.incompatible"));
        source["timingProvider"] = m_recording.value("timingProvider");
    }
    source["url"] = m_recording.value(flac ? "master" : "url");
    publish(source, flac ? "flac" : "m4a", first, last);
}

void RecitationLibrary::prepareQua(int first, int last, const QVariantMap &options)
{
    if (options.value("timed").toBool()) {
        const auto source = RecitationTimings::qua(m_quaChapter, m_chapter, first, last, options);
        if (source.isEmpty()) return fail(qtTrId("recitations.incompatible"));
        return publish(source, "mp3", first, last);
    }
    const auto slug = m_reciter.value("slug").toString();
    const QUrl url(QStringLiteral("https://qud-technologies-quranic-universal-aligner.hf.space/api/v1/recitations/%1/chapters/%2/audio")
        .arg(slug).arg(m_chapter));
    get(url, [this, first, last, slug](const QJsonObject &payload) {
        if (payload.value("recitation").toString() != slug || payload.value("chapter").toInt() != m_chapter)
            return fail(qtTrId("recitations.unavailable"));
        publish({{"url", payload.value("audio_url").toString()}}, "mp3", first, last);
    });
}

void RecitationLibrary::selectQua(bool aligned)
{
    m_recording = {{"timed", false}, {"audio", true}};
    if (!aligned || !m_reciter.value("timed").toList().contains(m_chapter)) {
        emit changed();
        return;
    }
    const auto slug = m_reciter.value("slug").toString();
    const int last = QuranCatalog::ayahCount(m_chapter);
    QUrl url(QStringLiteral("https://qud-technologies-quranic-universal-aligner.hf.space/api/v1/recitations/%1/chapters/%2/segments")
        .arg(slug).arg(m_chapter));
    url.setQuery(QUrlQuery{{"verse_from", "1"}, {"verse_to", QString::number(last)}, {"include_timestamps", "true"}});
    get(url, [this, slug, last](const QJsonObject &payload) {
        if (payload.value("recitation").toString() != slug || RecitationTimings::qua(payload, m_chapter, 1, last, {}).isEmpty())
            return fail(qtTrId("recitations.incompatible"));
        m_quaChapter = payload;
        m_recording["timed"] = true;
    });
}

void RecitationLibrary::publish(QVariantMap source, const QString &format, int first, int last)
{
    const auto url = QUrl(source.value("url").toString());
    if (!url.isValid() || (url.scheme() != "https" && url.scheme() != "http") || url.host().isEmpty())
        return fail(qtTrId("recitations.unavailable"));
    const auto slug = m_reciter.value("slug").toString();
    source["provider"] = m_provider;
    source["author"] = m_reciter.value("author");
    source["reading"] = m_reciter.value("reading");
    source["surah"] = m_chapter;
    source["verseFrom"] = first;
    source["verseTo"] = last;
    source["variant"] = format;
    source["sourceId"] = QStringLiteral("%1/%2/%3-%4/%5").arg(slug).arg(m_chapter).arg(first).arg(last).arg(format);
    source["sourceUrl"] = m_provider == "QUA" ? QStringLiteral("https://audio.qud.dev")
        : "https://listen2quraan.pages.dev/api/v1/reciters/" + slug + ".json";
    if (m_provider == "QUA")
        source["licenseUrl"] = QStringLiteral("https://github.com/QUD-Technologies/quranic-universal-audio/blob/main/LICENSE");
    const auto reference = first == 1 && last == QuranCatalog::ayahCount(m_chapter) ? QString::number(m_chapter)
        : QStringLiteral("%1.%2-%3").arg(m_chapter).arg(first).arg(last);
    source["name"] = QStringLiteral("%1 - %2.%3").arg(m_reciter.value("author").toString(), reference, format);
    emit ready(source);
}
