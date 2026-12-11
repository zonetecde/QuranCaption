#include "LinkArguments.h"

#include <QCoreApplication>
#include <QRegularExpression>
#include <QUrl>
#include <cmath>

namespace {
/** Converts a nonempty seconds, MM:SS or HH:MM:SS value to seconds, or -1 on invalid input. */
double seconds(const QString &text)
{
    static const QRegularExpression stamp(R"(^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$)");
    if (!stamp.match(text).hasMatch()) return -1;
    const auto parts = text.split(':');
    double result = 0;
    for (int i = 0; i < parts.size(); ++i) {
        bool ok;
        const double value = parts[i].toDouble(&ok);
        if (!ok || (i && value >= 60)) return -1;
        result = result * 60 + value;
    }
    return std::isfinite(result) ? result : -1;
}
}

QStringList LinkArguments::build(const QString &url, const QVariantMap &options, QString *error)
{
    const QUrl parsed(url.trimmed(), QUrl::StrictMode);
    if (!parsed.isValid() || parsed.host().isEmpty() || (parsed.scheme() != "https" && parsed.scheme() != "http")) {
        *error = qtTrId("media.link.invalidUrl");
        return {};
    }
    const auto mode = options.value("mode").toString();
    const auto from = options.value("start").toString().trimmed();
    const auto to = options.value("end").toString().trimmed();
    const double start = from.isEmpty() ? 0 : seconds(from);
    const double end = to.isEmpty() ? 0 : seconds(to);
    bool numeric;
    const int quality = options.value("quality", 0).toInt(&numeric);
    const auto qualities = mode == "audio" ? QList<int>{0, 96, 128, 192, 256, 320}
                                          : QList<int>{0, 360, 480, 720, 1080, 1440, 2160};
    if ((mode != "audio" && mode != "video" && mode != "video_no_audio") || !numeric || !qualities.contains(quality)
        || start < 0 || (!to.isEmpty() && end <= start)) {
        *error = qtTrId("media.link.invalidOptions");
        return {};
    }
    error->clear();
    QStringList args{"--ignore-config", "--no-plugin-dirs", "--no-playlist", "--playlist-end", "1",
                     "--no-simulate", "--no-colors", "--newline", "--progress", "--encoding", "utf-8",
                     "--progress-template", "download:PROGRESS:%(progress._percent_str)s",
                     "--print", "after_move:RESULT:%(.{id,title,webpage_url,uploader,acodec})j",
                     "-o", "media.%(ext)s"};
    if (mode == "audio") {
        args << "-f" << "ba/b" << "-x" << "--audio-format" << "mp3" << "--audio-quality"
             << (quality ? QString::number(quality) + 'K' : QStringLiteral("0"));
    } else {
        const auto limit = quality || mode == "video_no_audio"
            ? QString("[height<=%1]").arg(quality ? quality : 1080) : QString{};
        const auto format = mode == "video" ? "bv*" + limit + "+ba/b" + limit
                                            : "bv" + limit + "[ext=mp4]/bv" + limit + "/b"
                                                + (quality ? limit : QStringLiteral("[height<=?1080]"));
        args << "-f" << format << "--merge-output-format" << "mp4" << "--remux-video" << "mp4";
    }
    if (!from.isEmpty() || !to.isEmpty()) {
        args << "--download-sections" << '*' + QString::number(start, 'g', 15) + '-'
            + (to.isEmpty() ? QStringLiteral("inf") : QString::number(end, 'g', 15));
        if (mode != "audio" && options.value("precise").toBool()) args << "--force-keyframes-at-cuts";
    }
    return args << "--" << parsed.toString(QUrl::FullyEncoded);
}
