#include "ProjectStore.h"
#include "subtitles/corpus/QuranText.h"
#include "subtitles/edit/AlignmentProposal.h"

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
    return QuranText::resolve(content);
}

bool ProjectStore::setSegmentationMode(const QString &mode)
{
    auto project = m_session.currentProject();
    if (project.value("initialWorkflow") != "recitation" || (mode != "ai" && mode != "manual"))
        return false;
    project["segmentationMode"] = mode;
    return m_session.commitEdit(std::move(project));
}

bool ProjectStore::applyAlignment(const AlignmentProposal &proposal, bool replaceConflicts)
{
    return proposal.apply(m_session, replaceConflicts);
}
