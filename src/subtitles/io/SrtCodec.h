#pragma once

#include <QVariant>

namespace SrtCodec {
/** Decodes SubRip text while validating its encoding and cue intervals. */
QVariantList decode(const QByteArray &bytes);
}
