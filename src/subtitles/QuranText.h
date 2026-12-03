#pragma once

#include <QVariant>

namespace QuranText {

/** Returns the text, word count and pinned edition for one offline verse. */
QVariantMap verseInfo(int surah, int ayah);

/** Lists the chapters in the historical Quran Caption corpus. */
QVariantList chapters();

/** Returns selectable words from the requested edition, defaulting to the historical corpus. */
QVariantMap pickerVerse(int surah, int ayah, const QString &corpusVersion = {});

/** Lists the known unnumbered formulas in display order. */
QVariantList formulas();

/** Distinguishes an intentional silent cue from content that failed to resolve. */
bool isSilence(const QVariantMap &content);

/** Resolves a subtitle payload to its displayed text. */
QString resolve(const QVariantMap &content);
/** Resolves a clip as displayed, followed by its manual translations. */
QString clipText(const QVariantMap &clip);

}
