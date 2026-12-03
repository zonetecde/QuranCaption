#include "Mp4Export.h"
#include "Mp4Encoder.h"
#include "project/ProjectStore.h"
#include "subtitles/QuranText.h"
#include "subtitles/SubtitleRender.h"

#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QMediaPlayer>
#include <QSaveFile>
#include <QSet>
#include <QSize>
#include <QTemporaryDir>
#include <QThread>
#include <QTimer>

#include <algorithm>
#include <utility>

namespace {

struct ExportInput {
    QList<Mp4Segment> segments;
    QVariantList clips;
    QSize canvas;
    double fps = 0;
    qint64 durationUs = 0;
    QColor background;
};

struct MediaSpan {
    qint64 start = 0;
    qint64 end = 0;
    Mp4Source source;
    int videoOrder = -1;
};

/** Checks whether adjacent sections use consecutive samples from the same source. */
bool continues(const Mp4Segment &previous, const Mp4Segment &next)
{
    const qint64 elapsed = previous.outUs - previous.inUs;
    /** Compares the underlying stream and its advancing source offset. */
    const auto sameSource = [elapsed](const Mp4Source &left, const Mp4Source &right) {
        return left.url == right.url && (left.url.isEmpty() || left.inUs + elapsed == right.inUs);
    };
    return sameSource(previous.picture, next.picture)
        && std::equal(previous.audio.cbegin(), previous.audio.cend(), next.audio.cbegin(), next.audio.cend(), sameSource);
}

/** Resolves the top visible picture and every active sound source between timeline cuts. */
ExportInput inputFor(const ProjectStore &store, qint64 inUs = -1, qint64 outUs = -1)
{
    const bool markedRange = inUs != -1 || outUs != -1;
    if (markedRange && (inUs < 0 || outUs <= inUs))
        return {};
    const qint64 origin = markedRange ? inUs : 0;
    const QVariantMap project = store.currentProject();
    const QVariantMap canvas = project.value("canvas").toMap();
    const int width = canvas.value("width").toInt();
    const int height = canvas.value("height").toInt();
    const int fpsNum = canvas.value("fpsNum").toInt();
    const int fpsDen = canvas.value("fpsDen").toInt();
    if (width <= 0 || height <= 0 || width % 2 || height % 2 || width > 4096 || height > 4096
        || fpsNum <= 0 || fpsDen <= 0)
        return {};

    const double fps = double(fpsNum) / fpsDen;
    if (fps < 1 || fps > 60)
        return {};

    QHash<QString, QString> trackKinds;
    QHash<QString, int> videoOrder;
    QSet<QString> disabledTracks;
    const auto tracks = project.value("tracks").toList();
    for (qsizetype i = 0; i < tracks.size(); ++i) {
        const auto track = tracks[i].toMap();
        const QString kind = track.value("kind").toString();
        const QString id = track.value("id").toString();
        trackKinds.insert(id, kind);
        if (!track.value("outputEnabled", true).toBool())
            disabledTracks.insert(id);
        if (kind == "video")
            videoOrder.insert(id, int(i));
    }

    QVariantList renderClips;
    QList<MediaSpan> media;
    QList<qint64> cuts{0};
    qint64 end = 0;
    for (const QVariant &entry : project.value("clips").toList()) {
        QVariantMap clip = entry.toMap();
        const QString track = clip.value("trackId").toString();
        const QString kind = trackKinds.value(track);
        const qint64 originalStart = clip.value("inUs").toLongLong();
        const qint64 originalEnd = clip.value("outUs").toLongLong();
        end = qMax(end, originalEnd);
        const qint64 start = qMax(originalStart, origin);
        const qint64 out = markedRange ? qMin(originalEnd, outUs) : originalEnd;
        if (disabledTracks.contains(track) || start >= out)
            continue;
        if (kind == "subtitle") {
            const QVariantList translations = clip.value("translations").toList();
            if (QuranText::resolve(clip.value("content").toMap()).isEmpty()
                || std::any_of(translations.cbegin(), translations.cend(), [](const QVariant &entry) {
                    return entry.toMap().value("kind").toString() != "freeText";
                }))
                return {};
            clip["inUs"] = start - origin;
            clip["outUs"] = out - origin;
            renderClips.append(clip);
            continue;
        }
        const QUrl source = store.assetUrl(clip.value("assetId").toString());
        if ((kind != "video" && kind != "audio") || !source.isLocalFile())
            return {};
        const qint64 sourceStart = clip.value("sourceInUs").toLongLong() + start - originalStart;
        media.append({start - origin, out - origin, {source, sourceStart}, videoOrder.value(track, -1)});
        cuts.append(start - origin);
        cuts.append(out - origin);
    }

    if (markedRange && outUs > end)
        return {};
    const qint64 duration = markedRange ? outUs - origin : end;
    cuts.append(duration);
    std::sort(cuts.begin(), cuts.end());
    cuts.erase(std::unique(cuts.begin(), cuts.end()), cuts.end());
    QList<Mp4Segment> segments;
    for (qsizetype i = 1; i < cuts.size(); ++i) {
        Mp4Segment part{cuts[i - 1], cuts[i], {}, {}};
        int top = -1;
        for (const auto &span : std::as_const(media)) {
            if (span.start > part.inUs || span.end < part.outUs)
                continue;
            const Mp4Source source{span.source.url, span.source.inUs + part.inUs - span.start};
            if (span.videoOrder < 0) {
                part.audio.append(source);
            } else if (span.videoOrder >= top) {
                part.picture = source;
                top = span.videoOrder;
            }
        }
        if (!segments.isEmpty() && continues(segments.constLast(), part))
            segments.last().outUs = part.outUs;
        else
            segments.append(std::move(part));
    }

    const QColor background(canvas.value("background", "#090b0d").toString());
    return {segments, SubtitleRender::clipsInTrackOrder(tracks, renderClips), QSize(width, height), fps, duration, background};
}

/** Streams the finished file without loading the complete MP4 into memory. */
bool transfer(QFile &source, QIODevice &target)
{
    QByteArray buffer(1024 * 1024, Qt::Uninitialized);
    while (!QThread::currentThread()->isInterruptionRequested()) {
        const qint64 count = source.read(buffer.data(), buffer.size());
        if (count < 0 || (count > 0 && target.write(buffer.constData(), count) != count))
            return false;
        if (count == 0)
            return true;
    }
    return false;
}

/** Preserves any existing local destination until a complete copy is ready. */
bool writeDestination(const QString &temporaryFile, const QUrl &destination)
{
    QFile source(temporaryFile);
    if (!source.open(QIODevice::ReadOnly))
        return false;
    if (destination.isLocalFile()) {
        QSaveFile target(destination.toLocalFile());
        return target.open(QIODevice::WriteOnly) && transfer(source, target)
            && !QThread::currentThread()->isInterruptionRequested() && target.commit();
    }

    QFile target(destination.toString(QUrl::FullyEncoded));
    if (!target.open(QIODevice::WriteOnly | QIODevice::Truncate))
        return false;
    const bool copied = transfer(source, target) && target.flush();
    target.close();
    return copied && target.error() == QFileDevice::NoError;
}

}

Mp4Export::Mp4Export(ProjectStore &store, QObject *parent) : QObject(parent), m_store(store)
{
    connect(&store, &ProjectStore::currentProjectChanged, this, [this] {
        if (m_retryStage && !retryAvailable()) {
            m_retryStage.reset();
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

Mp4Export::~Mp4Export()
{
    if (m_writer)
        m_writer->requestInterruption();
    if (m_encoder) {
        m_encoder->disconnect(this);
        m_encoder->cancel();
        delete m_encoder;
    }
}

bool Mp4Export::available() const
{
    return !inputFor(m_store).segments.isEmpty();
}

bool Mp4Export::retryAvailable() const
{
    const auto project = m_store.currentProject();
    return m_retryStage && project.value("id").toString() == m_projectId
        && project.value("revision").toLongLong() == m_revision;
}

bool Mp4Export::cancelAvailable() const
{
    return running() && !m_canceling && (!publishing() || m_destination.isLocalFile());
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
    m_canceling = false;
    const ExportInput input = inputFor(m_store, inUs, outUs);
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

    m_destination = destination;
    if (isPreparedRange(inUs, outUs)) {
        m_stage = std::move(m_retryStage);
        m_progress = 1;
        emit progressChanged();
        publish(m_stage->filePath("video.mp4"));
        return;
    }

    m_retryStage.reset();
    m_projectId = project.value("id").toString();
    m_revision = project.value("revision").toLongLong();
    m_rangeInUs = inUs;
    m_rangeOutUs = outUs;
    m_stage = std::make_shared<QTemporaryDir>(QDir::temp().filePath("qurancaption-export-XXXXXX"));
    if (!m_stage->isValid()) {
        finish(qtTrId("editor.export.destinationError"));
        return;
    }
    m_progress = 0;
    auto *encoder = new Mp4Encoder(this);
    m_encoder = encoder;
    const QString temporaryFile = m_stage->filePath("video.mp4");

    connect(encoder, &Mp4Encoder::progressChanged, this, [this](double value) {
        m_progress = value;
        emit progressChanged();
    });
    connect(encoder, &Mp4Encoder::finished, this, [this, encoder, temporaryFile, input](const QString &errorId) {
        m_encoder = nullptr;
        encoder->deleteLater();
        if (m_canceling)
            finish();
        else if (errorId.isEmpty())
            verify(temporaryFile, input.durationUs, input.fps);
        else
            finish(qtTrId(errorId.toUtf8().constData()));
    });
    emit progressChanged();
    emit stateChanged();
    encoder->start(input.segments, QUrl::fromLocalFile(temporaryFile), input.clips, input.canvas, input.fps,
                   input.background);
}

void Mp4Export::cancel()
{
    if (!cancelAvailable())
        return;
    if (m_writer) {
        m_canceling = true;
        m_writer->requestInterruption();
        emit stateChanged();
        return;
    }
    if (m_encoder) {
        m_canceling = true;
        m_encoder->cancel();
        emit stateChanged();
        return;
    }
    finish();
}

void Mp4Export::verify(const QString &temporaryFile, qint64 expectedUs, double fps)
{
    auto *player = new QMediaPlayer(this);
    m_probe = player;
    /** Rejects the candidate once if probing fails. */
    const auto failVerification = [this, player] {
        if (m_probe == player)
            finish(qtTrId("editor.export.verifyError"));
    };
    connect(player, &QMediaPlayer::mediaStatusChanged, this,
            [this, player, temporaryFile, expectedUs, fps, failVerification](QMediaPlayer::MediaStatus status) {
        if (m_probe != player || status != QMediaPlayer::LoadedMedia)
            return;
        if (!player->hasVideo() || !player->hasAudio()
            || qAbs(expectedUs - player->duration() * 1000) > qRound64(1000000 / fps)) {
            failVerification();
            return;
        }
        m_probe = nullptr;
        player->setSource({});
        player->deleteLater();
        if (m_destination.isEmpty()) {
            m_retryStage = m_stage;
            if (!retryAvailable())
                m_retryStage.reset();
            finish();
        } else {
            publish(temporaryFile);
        }
    });
    connect(player, &QMediaPlayer::errorOccurred, this, failVerification);
    QTimer::singleShot(10000, player, failVerification);
    player->setSource(QUrl::fromLocalFile(temporaryFile));
}

void Mp4Export::publish(const QString &temporaryFile)
{
    const auto written = std::make_shared<bool>(false);
    auto *writer = QThread::create([temporaryFile, destination = m_destination, stage = m_stage, written] {
        *written = writeDestination(temporaryFile, destination);
    });
    m_writer = writer;
    writer->setParent(this);
    connect(writer, &QThread::finished, this, [this, writer, written] {
        m_writer = nullptr;
        writer->deleteLater();
        if (*written) {
            m_output = m_destination;
            finish();
        } else if (m_canceling) {
            finish();
        } else {
            m_retryStage = m_stage;
            if (!retryAvailable())
                m_retryStage.reset();
            finish(qtTrId("editor.export.publishError"));
        }
    });
    emit stateChanged();
    writer->start();
}

void Mp4Export::finish(const QString &errorMessage)
{
    if (m_probe) {
        auto *player = m_probe.data();
        m_probe = nullptr;
        player->setSource({});
        player->deleteLater();
    }
    m_stage.reset();
    m_errorMessage = errorMessage;
    emit stateChanged();
}
