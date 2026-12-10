#include "segmentation/SegmentationJob.h"
#include "app/UserSettings.h"

bool SegmentationJob::hasCloudToken() const { return !m_settings.cloudToken().isEmpty(); }

QString SegmentationJob::cloudTokenError() const
{
    return m_cloudTokenError.isEmpty() && !m_settings.readable()
        ? qtTrId("segmentation.tokenReadError") : m_cloudTokenError;
}

void SegmentationJob::saveCloudToken(const QString &token)
{
    const auto value = token.trimmed();
    if (value.isEmpty())
        return;
    const bool saved = m_settings.saveCloudToken(value);
    m_cloudTokenError = saved ? QString{} : qtTrId("segmentation.tokenWriteError");
    emit cloudTokenChanged();
    if (saved)
        emit cloudTokenSaved();
}
