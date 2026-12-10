#include "AlignmentSettings.h"

AlignmentSettings AlignmentSettings::from(const QVariantMap &values, const QString &cloudToken)
{
    return {values.value("model") == "Large" ? QStringLiteral("Large") : QStringLiteral("Base"),
            values.value("device") == "CPU" ? QStringLiteral("CPU") : QStringLiteral("GPU"),
            cloudToken,
            qBound(0, values.value("startEarlierMs", 100).toInt(), 1000),
            qBound(0, values.value("endLaterMs", 200).toInt(), 1000),
            values.value("keepVisible").toBool()};
}

QVariantList AlignmentSettings::timed(QVariantList cues, bool local, qint64 durationUs) const
{
    qint64 previousEnd = 0;
    for (qsizetype i = 0; i < cues.size(); ++i) {
        auto cue = cues[i].toMap();
        const qint64 start = cue.value("inUs").toLongLong(), end = cue.value("outUs").toLongLong();
        const bool hasNext = i + 1 < cues.size();
        const qint64 next = hasNext ? cues[i + 1].toMap().value("inUs").toLongLong() : durationUs;
        if (local) {
            const qint64 padded = qMin(start, qMax(previousEnd, start - 1000LL * startEarlierMs));
            cue["inUs"] = padded;
            cue["outUs"] = qMax(end, qMin(next, end + 1000LL * endLaterMs));
            if (start != padded && cue.contains("words")) {
                auto words = cue.value("words").toList();
                for (auto &entry : words) {
                    auto word = entry.toMap();
                    for (auto key : {"startUs", "endUs"})
                        word[key] = word.value(key).toLongLong() + start - padded;
                    entry = word;
                }
                cue["words"] = words;
            }
        }
        previousEnd = cue.value("outUs").toLongLong();
        if (keepVisible && i && start >= cues[i - 1].toMap().value("outUs").toLongLong()) {
            auto prior = cues[i - 1].toMap();
            prior["outUs"] = cue.value("inUs");
            cues[i - 1] = prior;
        }
        cues[i] = cue;
    }
    return cues;
}
