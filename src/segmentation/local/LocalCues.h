#pragma once

#include <QJsonObject>
#include <QVariantList>

namespace LocalCues {
/** Maps QuranReciteToText's canonical output.json into chronological timeline cues. */
QVariantList fromOutput(const QJsonObject &output);
}
