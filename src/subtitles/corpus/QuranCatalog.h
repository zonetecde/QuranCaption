#pragma once

#include <QStringList>
#include <QVariant>

namespace QuranCatalog {
extern const QString reading;
extern const QString edition;
extern const QString historicalEdition;

/** Returns the count indexed from the default edition. */
int ayahCount(int surah);
/** Returns the chapter metadata in picker order. */
QVariantList chapters();
/** Resolves the text for a formula in the embedded formula catalog. */
QString formulaText(const QString &id);
/** Looks up word units in the edition recorded by the subtitle. */
QStringList verseWords(int surah, int ayah, const QString &corpusVersion);
/** Returns the indexed Hafs glosses and readings when the picker verse has the same word count. */
QVariantList wordAnnotations(int surah, int ayah, qsizetype wordCount);
}
