#pragma once

#include <QElapsedTimer>
#include <QHash>
#include <QImage>
#include <QPointer>
#include <QStringList>
#include <QTimer>
#include <QUrl>
#include <QVariant>

class ProjectStore;
namespace CompositionPlanner { struct ActiveMedia; }
class QMediaPlayer;
class QVideoSink;

/** Evaluates active clips for the editor monitor and mixes their playback outputs. */
class MediaPreview : public QObject
{
    Q_OBJECT
    Q_PROPERTY(qint64 positionUs READ positionUs NOTIFY positionChanged)
    Q_PROPERTY(qint64 durationUs READ durationUs NOTIFY durationChanged)
    Q_PROPERTY(bool playing READ playing NOTIFY playingChanged)
    Q_PROPERTY(double playbackRate READ playbackRate WRITE setPlaybackRate NOTIFY playbackRateChanged)
    Q_PROPERTY(QUrl subtitleSource READ subtitleSource NOTIFY subtitleChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY errorMessageChanged)

public:
    /** Follows edits and project changes without depending on the lifetime of the QML window. */
    explicit MediaPreview(ProjectStore &store, QObject *parent = nullptr);

    /** Returns the current project time in microseconds. */
    qint64 positionUs() const { return m_positionUs; }
    /** Returns the last clip end, or zero for an empty timeline. */
    qint64 durationUs() const { return m_durationUs; }
    /** Reports whether the timeline clock is advancing. */
    bool playing() const { return m_tick.isActive(); }
    /** Returns the monitor transport speed relative to project time. */
    double playbackRate() const { return m_playbackRate; }
    /** Changes the preview clock and active decoders at the current playhead. */
    void setPlaybackRate(double rate);
    /** Returns the source for the visible subtitle stack. */
    QUrl subtitleSource() const;
    /** Returns the latest playback error. */
    QString errorMessage() const { return m_errorMessage; }

    /** Routes the selected video to the current QML monitor. */
    Q_INVOKABLE void setVideoSink(QObject *sink);
    /** Moves the playhead to a project time and updates the monitor. */
    Q_INVOKABLE void seek(qint64 positionUs);
    /** Pauses playback and moves along the project frame grid. */
    Q_INVOKABLE void stepFrames(int count);
    /** Returns the current composed monitor image, or an invalid variant while video is unavailable. */
    Q_INVOKABLE QVariant captureFrame() const;
    /** Publishes a captured monitor composition as a PNG and returns a translated failure. */
    Q_INVOKABLE QString saveFrame(const QImage &image, const QUrl &destination) const;
    /** Starts or pauses the timeline clock. */
    Q_INVOKABLE void togglePlayback();

signals:
    /** Notifies views when the playhead moves. */
    void positionChanged();
    /** Notifies views when the timeline end changes. */
    void durationChanged();
    /** Notifies views when transport starts or pauses. */
    void playingChanged();
    /** Notifies transport controls when the effective speed changes. */
    void playbackRateChanged();
    /** Notifies the monitor when the visible subtitle stack changes. */
    void subtitleChanged();
    /** Notifies views when a playback error appears or clears. */
    void errorMessageChanged();

private:
    /** Recalculates playback after the open project changes. */
    void projectChanged();
    /** Updates time, active sources and the monitor for the supplied position. */
    void synchronize(qint64 positionUs, bool seek = false);
    /** Releases active decoders whose private file changed during an asset edit. */
    void refreshPlayerSources();
    /** Displays the selected photograph until a different source becomes visible. */
    bool displayStill(const QString &assetId);
    /** Updates decoder sources for the current transport position. */
    void synchronizePlayers(const CompositionPlanner::ActiveMedia &active, bool seek);
    /** Brings a loaded player to the clip's current source time. */
    void synchronizePlayer(QMediaPlayer &player, bool seek);
    /** Creates or reuses the player for one occurrence and configures its outputs. */
    void activate(const QVariantMap &clip, bool video, bool audio);
    /** Updates the reported playback error. */
    void setErrorMessage(const QString &message);

    ProjectStore &m_store;
    QVariantMap m_project;
    QHash<QString, QMediaPlayer *> m_players;
    QPointer<QVideoSink> m_sink;
    QPointer<QMediaPlayer> m_videoPlayer;
    QHash<QString, QUrl> m_stillSources;
    QUrl m_stillUrl;
    QImage m_stillFrame;
    QTimer m_tick;
    QElapsedTimer m_clock;
    qint64 m_clockOriginUs = 0;
    double m_playbackRate = 1.0;
    /** Samples the running clock using the rate active since its last restart. */
    qint64 clockPositionUs() const;
    qint64 m_positionUs = 0;
    qint64 m_durationUs = 0;
    QVariantList m_subtitleClips;
    QStringList m_subtitleTexts;
    QString m_errorMessage;
};
