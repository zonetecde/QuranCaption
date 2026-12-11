#include "segmentation/SegmentationJob.h"
#include "segmentation/AlignmentProvider.h"
#include "app/UserSettings.h"
#include "segmentation/AlignmentRun.h"
#include "project/document/TimelineQueries.h"
#include "segmentation/audio/TimelineWav.h"
#include "subtitles/corpus/QuranText.h"
#include "ui/project/ProjectStore.h"

#include <QtConcurrentRun>
#include <QFutureWatcher>

SegmentationJob::SegmentationJob(ProjectStore &store, UserSettings &settings, QObject *parent)
    : QObject(parent), m_store(store), m_settings(settings)
{
    connect(&settings, &UserSettings::cloudTokenChanged, this, [this] {
        m_cloudTokenError.clear();
        emit cloudTokenChanged();
    });
    connect(&store, &ProjectStore::currentProjectChanged, this, [this] {
        if (!m_run)
            return;
        const auto project = m_store.currentProject();
        if (m_run->matchesInput(project))
            m_proposal.revision = project.value("revision").toLongLong();
        else {
            release();
            setState("error", qtTrId("segmentation.stale"));
        }
    });
}

SegmentationJob::~SegmentationJob() { release(); }

bool SegmentationJob::localAvailable() const
{
    return AlignmentProvider::localAvailable();
}

void SegmentationJob::release()
{
    if (m_run)
        m_run->canceled.store(true);
    if (m_provider) {
        m_provider->disconnect(this);
        // A canceled Windows worker may still be closing its WAV handle.
        connect(m_provider, &QObject::destroyed, [run = m_run] {});
        m_provider->cancel();
        m_provider->deleteLater();
        m_provider = nullptr;
    }
    m_run.reset();
    m_proposal = {};
    m_preview.clear();
}

void SegmentationJob::cancel()
{
    release();
    setState("idle");
}

void SegmentationJob::start(bool local, const QVariantMap &options)
{
    release();
    const auto run = std::make_shared<AlignmentRun>();
    run->settings = AlignmentSettings::from(options, local ? QString{} : m_settings.cloudToken());
    run->snapshot = m_store.currentProject();
    const auto track = run->snapshot.value("quranTrackId").toString();
    if (track.isEmpty() || ProjectData::isLocked(run->snapshot.value("tracks").toList(), track)) {
        setState("error", qtTrId("editor.subtitle.quranTrackUnavailable"));
        return;
    }
    if (local && !localAvailable()) {
        setState("error", qtTrId("segmentation.unsupported"));
        return;
    }
    if (!run->directory.isValid()) {
        setState("error", qtTrId("segmentation.wavError"));
        return;
    }
    m_run = run;
    QHash<QString, QUrl> assets;
    for (const auto &entry : run->snapshot.value("assets").toList()) {
        const auto id = entry.toMap().value("id").toString();
        assets.insert(id, m_store.assetUrl(id));
    }
    setState("mixing", qtTrId("segmentation.mixing"));
    auto *watcher = new QFutureWatcher<QString>(this);
    connect(watcher, &QFutureWatcher<QString>::finished, this, [this, watcher, run, local] {
        const QString error = watcher->result();
        watcher->deleteLater();
        if (m_run != run)
            return;
        if (error.isEmpty()) {
            align(local);
        } else {
            release();
            setState("error", error);
        }
    });
    watcher->setFuture(QtConcurrent::run([run, assets] {
        QString error;
        if (!TimelineWav::write(run->snapshot, assets, run->directory.filePath("timeline.wav"), run->canceled, error, &run->durationUs)
            && error.isEmpty())
            error = qtTrId("segmentation.audioReadError");
        return error;
    }));
}

void SegmentationJob::align(bool local)
{
    m_provider = AlignmentProvider::create(local, m_run->settings, this);
    connect(m_provider, &AlignmentProvider::progress, this, [this](const QString &msg) { setState("aligning", msg); });
    connect(m_provider, &AlignmentProvider::failed, this, [this](const QString &msg) { release(); setState("error", msg); });
    connect(m_provider, &AlignmentProvider::finished, this, [this, local](const QVariantList &cues) {
        QString error;
        const auto timed = m_run->settings.timed(cues, local, m_run->durationUs);
        m_proposal = AlignmentProposal::prepare(m_store.currentProject(), timed, error);
        if (!error.isEmpty()) {
            release();
            setState("error", error);
            return;
        }
        for (auto entry : m_proposal.clips) {
            auto clip = entry.toMap();
            clip["text"] = QuranText::resolve(clip.value("content").toMap());
            m_preview.append(clip);
        }
        setState("review");
    });
    setState("aligning", qtTrId("segmentation.aligning"));
    m_provider->start(m_run->directory.filePath("timeline.wav"));
}

bool SegmentationJob::apply(bool replaceConflicts)
{
    if (m_stage != "review")
        return false;
    const auto proposal = m_proposal;
    release();
    const bool saved = m_store.applyAlignment(proposal, replaceConflicts);
    setState(saved ? "idle" : "error", saved ? QString{} : m_store.errorMessage());
    return saved;
}
