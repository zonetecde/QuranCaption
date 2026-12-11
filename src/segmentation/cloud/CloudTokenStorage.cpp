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
    if (m_settings.saveCloudToken(value)) {
        emit cloudTokenSaved();
    } else {
        m_cloudTokenError = qtTrId("segmentation.tokenWriteError");
        emit cloudTokenChanged();
    }
}
