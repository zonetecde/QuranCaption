#include "ProjectStore.h"
#include "subtitles/corpus/QuranText.h"

QVariantMap ProjectStore::quranVerse(int surah, int ayah) const
{
    return QuranText::verseInfo(surah, ayah);
}
QVariantList ProjectStore::quranChapters() const
{
    return QuranText::chapters();
}
QVariantMap ProjectStore::quranPickerVerse(int surah, int ayah, const QString &corpusVersion) const
{
    return QuranText::pickerVerse(surah, ayah, corpusVersion);
}
QVariantList ProjectStore::subtitleFormulas() const
{
    return QuranText::formulas();
}
QString ProjectStore::subtitleText(const QVariantMap &content) const
{
    return QuranText::isSilence(content) ? qtTrId("editor.subtitle.formula.silence") : QuranText::resolve(content);
}
