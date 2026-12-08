#include "Mp4Export.h"
#include "ExportJob.h"
#include "composition/CompositionPlanner.h"
#include "ui/project/ProjectStore.h"

#include <QFileInfo>

#include <algorithm>

Mp4Export::Mp4Export(ProjectStore &store, QObject *parent)
    : QObject(parent), m_store(store), m_job(std::make_unique<ExportJob>())
{
    connect(m_job.get(), &ExportJob::progressChanged, this, [this](double value) {
        m_progress = value;
        emit progressChanged();
    });
    connect(m_job.get(), &ExportJob::stateChanged, this, &Mp4Export::stateChanged);
    connect(m_job.get(), &ExportJob::finished, this, &Mp4Export::finish);
    connect(&store, &ProjectStore::currentProjectChanged, this, [this] {
        if (m_job->hasPrepared() && !retryAvailable()) {
            m_job->clearPrepared();
            emit stateChanged();
        }
        if (!running() && m_projectId != m_store.currentProject().value("id").toString()
            && (!m_output.isEmpty() || !m_errorMessage.isEmpty())) {
            m_output.clear();
            m_errorMessage.clear();
            emit stateChanged();
        }
        emit availableChanged();
    });
}

Mp4Export::~Mp4Export() = default;

CompositionPlan Mp4Export::plan(qint64 inUs, qint64 outUs) const
{
    return CompositionPlanner::forExport(m_store.currentProject(), [this](const QString &id) {
        return m_store.assetUrl(id);
    }, inUs, outUs);
}

bool Mp4Export::running() const
{
    return m_job->running();
}

bool Mp4Export::publishing() const
{
    return m_job->publishing();
}

bool Mp4Export::available() const
{
    return !plan(-1, -1).segments.isEmpty();
}

bool Mp4Export::retryAvailable() const
{
    const auto project = m_store.currentProject();
    return m_job->hasPrepared() && project.value("id").toString() == m_projectId
        && project.value("revision").toLongLong() == m_revision;
}

bool Mp4Export::cancelAvailable() const
{
    return m_job->cancelAvailable();
}

bool Mp4Export::isPreparedRange(qint64 inUs, qint64 outUs) const
{
    return m_rangeInUs == inUs && m_rangeOutUs == outUs && retryAvailable();
}

void Mp4Export::prepare()
{
    prepareRange(-1, -1);
}

void Mp4Export::prepareRange(qint64 inUs, qint64 outUs)
{
    if (!isPreparedRange(inUs, outUs))
        begin({}, true, inUs, outUs);
}

void Mp4Export::start(const QUrl &destination)
{
    startRange(destination, -1, -1);
}

void Mp4Export::startRange(const QUrl &destination, qint64 inUs, qint64 outUs)
{
    begin(destination, false, inUs, outUs);
}

void Mp4Export::begin(const QUrl &destination, bool prepareOnly, qint64 inUs, qint64 outUs)
{
    if (running())
        return;
    m_output.clear();
    m_errorMessage.clear();
    const auto input = plan(inUs, outUs);
    if (input.segments.isEmpty()) {
        finish(qtTrId("editor.export.profile"));
        return;
    }
    const auto project = m_store.currentProject();
    const auto assets = project.value("assets").toList();
    const QFileInfo target(destination.toLocalFile());
    /** Protects private source copies, including those outside the selected range. */
    const bool replacesSource = destination.isLocalFile()
        && std::any_of(assets.cbegin(), assets.cend(), [this, &target](const QVariant &entry) {
            const QUrl source = m_store.assetUrl(entry.toMap().value("id").toString());
            return source.isLocalFile() && QFileInfo(source.toLocalFile()) == target;
        });
    if (!prepareOnly && ((!destination.isLocalFile() && destination.scheme() != "content") || replacesSource
        || (destination.isLocalFile() && target.suffix().compare("mp4", Qt::CaseInsensitive) != 0))) {
        finish(qtTrId("editor.export.destinationError"));
        return;
    }

    if (isPreparedRange(inUs, outUs)) {
        m_job->publishPrepared(destination);
        return;
    }

    m_projectId = project.value("id").toString();
    m_revision = project.value("revision").toLongLong();
    m_rangeInUs = inUs;
    m_rangeOutUs = outUs;
    m_job->start(input, destination);
}

void Mp4Export::cancel()
{
    m_job->cancel();
}

void Mp4Export::finish(const QString &errorMessage, const QUrl &output)
{
    if (m_job->hasPrepared() && !retryAvailable())
        m_job->clearPrepared();
    m_output = output;
    m_errorMessage = errorMessage;
    emit stateChanged();
}
