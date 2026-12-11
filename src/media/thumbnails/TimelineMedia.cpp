#include "TimelineMedia.h"
#include "ThumbnailQueue.h"
#include "WaveformExtractor.h"
#include "ui/project/ProjectStore.h"
#include "project/document/TimelineQueries.h"

#include <limits>

TimelineMedia::TimelineMedia(ProjectStore &store, QObject *parent)
    : QObject(parent), m_store(store),
      m_thumbnails(new ThumbnailQueue([this] { notifyChanged(); }, this)),
      m_waveforms(new WaveformExtractor([this] { notifyChanged(); }, this))
{
    connect(&store, &ProjectStore::currentProjectChanged, this, &TimelineMedia::resetForProject);
    resetForProject();
}

void TimelineMedia::installImageProvider(QQmlEngine &engine)
{
    m_thumbnails->installImageProvider(engine);
}

void TimelineMedia::requestThumbnails(const QString &assetId, const QVariantList &timesUs)
{
    if (ProjectData::isStillImage(m_store.currentProject(), assetId)) return;
    const qint64 durationUs = streamDuration(assetId, QStringLiteral("video"));
    const QUrl source = m_store.assetUrl(assetId);
    if (!m_projectId.isEmpty() && durationUs > 0 && !source.isEmpty())
        m_thumbnails->request(assetId, source, durationUs, timesUs);
}

QUrl TimelineMedia::thumbnail(const QString &assetId, qint64 sourceUs) const
{
    if (ProjectData::isStillImage(m_store.currentProject(), assetId)) return m_store.assetUrl(assetId);
    return m_thumbnails->thumbnail(assetId, sourceUs);
}

void TimelineMedia::requestWaveform(const QString &assetId)
{
    if (m_projectId.isEmpty() || m_waveforms->contains(assetId))
        return;
    const qint64 durationUs = streamDuration(assetId, QStringLiteral("audio"));
    const QUrl source = m_store.assetUrl(assetId);
    if (durationUs > 0 && !source.isEmpty())
        m_waveforms->request(assetId, source, durationUs);
}

QVariantList TimelineMedia::waveform(const QString &assetId) const
{
    return m_waveforms->waveform(assetId);
}

void TimelineMedia::resetForProject()
{
    const QString id = m_store.currentProject().value("id").toString();
    if (id == m_projectId)
        return;
    m_projectId = id;
    m_thumbnails->reset(id);
    m_waveforms->reset();
    notifyChanged();
}

qint64 TimelineMedia::streamDuration(const QString &assetId, const QString &kind) const
{
    const auto assets = m_store.currentProject().value("assets").toList();
    for (const QVariant &entry : assets) {
        const auto asset = entry.toMap();
        if (asset.value("id").toString() != assetId)
            continue;
        const auto streams = asset.value("streams").toList();
        for (const QVariant &streamEntry : streams) {
            const auto stream = streamEntry.toMap();
            if (stream.value("kind").toString() == kind)
                return stream.value("durationUs").toLongLong();
        }
        break;
    }
    return 0;
}

void TimelineMedia::notifyChanged()
{
    m_revision = m_revision == std::numeric_limits<int>::max() ? 0 : m_revision + 1;
    emit changed();
}
