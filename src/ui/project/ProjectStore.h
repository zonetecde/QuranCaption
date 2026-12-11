#pragma once

#include "media/import/MediaImportJob.h"
#include "project/session/EditSession.h"

#include <QColor>
#include <QObject>
#include <QUrl>
#include <QVariant>

struct AlignmentProposal;

/** Exposes the edit session and project services to Qt Quick. */
class ProjectStore : public QObject
{
    Q_OBJECT
    Q_PROPERTY(QVariantList projects READ projects NOTIFY projectsChanged)
    Q_PROPERTY(QVariantMap currentProject READ currentProject NOTIFY currentProjectChanged)
    Q_PROPERTY(QVariantMap editorProject READ currentProject NOTIFY projectContentChanged)
    Q_PROPERTY(QString segmentationMode READ segmentationMode NOTIFY currentProjectChanged)
    Q_PROPERTY(QString errorMessage READ errorMessage NOTIFY errorMessageChanged)
    Q_PROPERTY(bool importing READ importing NOTIFY importingChanged)
    Q_PROPERTY(bool canUndo READ canUndo NOTIFY historyChanged)
    Q_PROPERTY(QVariantMap canvasOffer READ canvasOffer NOTIFY currentProjectChanged)
    Q_PROPERTY(bool canRedo READ canRedo NOTIFY historyChanged)

public:
    /** Loads the library from the private projects directory. */
    explicit ProjectStore(const QString &projectsDirectory, QObject *parent = nullptr);

    /** Returns the projects with readable manifests. */
    QVariantList projects() const { return m_session.projects(); }
    /** Returns the open manifest, or an empty map when no project is open. */
    QVariantMap currentProject() const { return m_session.currentProject(); }
    /** Returns the active segmentation tab saved in the project. */
    QString segmentationMode() const { return m_session.currentProject().value("segmentationMode").toString(); }
    /** Returns the latest failed operation's diagnostic. */
    QString errorMessage() const { return m_session.errorMessage(); }
    /** Reports whether a file is being copied or probed. */
    bool importing() const { return m_import.isRunning(); }
    /** Returns the first video format when it differs from the project and has not been offered. */
    QVariantMap canvasOffer() const;
    /** Reports whether the open project has an edit to undo. */
    bool canUndo() const;
    /** Reports whether the open project has an edit to redo. */
    bool canRedo() const;

    /** Saves and opens a new project with the chosen workflow, canvas and status. */
    Q_INVOKABLE bool createProject(const QString &title, const QString &workflow,
                                   const QString &orientation, const QString &status);
    /** Opens the durable manifest for a project UUID. */
    Q_INVOKABLE bool openProject(const QString &id);
    /** Closes the current project. */
    Q_INVOKABLE void closeProject();
    /** Copies and probes a source before adding it to the media bin. */
    Q_INVOKABLE void importMedia(const QUrl &source, const QString &relocateId = {});
    /** Removes the bin entry and its editable occurrences as one history operation. */
    Q_INVOKABLE bool removeAsset(const QString &assetId);
    /** Resolves a bin asset to its private file when it is available. */
    Q_INVOKABLE QUrl assetUrl(const QString &assetId) const;
    /** Places the asset's primary streams at the timeline cursor. */
    Q_INVOKABLE bool insertAsset(const QString &assetId, qint64 atUs);
    /** Projects a bin or clip drop, including any new destination lane, without saving. */
    Q_INVOKABLE QVariantMap previewDrop(const QString &sourceId, bool fromBin, qint64 atUs,
                                         const QString &trackId, const QString &newTrack,
                                         const QVariantList &selection = {}) const;
    /** Commits the same drop projection as a single undoable timeline edit. */
    Q_INVOKABLE bool dropOnTimeline(const QString &sourceId, bool fromBin, qint64 atUs,
                                     const QString &trackId, const QString &newTrack,
                                     const QVariantList &selection = {});
    /** Projects an overwrite move without changing the saved timeline. */
    Q_INVOKABLE QVariantList previewMove(const QString &clipId, qint64 inUs, const QString &trackId) const;
    /** Marks a flagged Qur'an clip as visited in the open project. */
    Q_INVOKABLE bool markSubtitleReviewed(const QString &clipId);
    /** Records the format answer and optionally matches the canvas through project history. */
    Q_INVOKABLE bool answerCanvasOffer(bool match);
    /** Saves an opaque solid canvas color as one undoable edit. */
    Q_INVOKABLE bool setCanvasBackground(const QColor &background);
    /** Moves an occurrence and its linked companion, overwriting only the destination ranges. */
    Q_INVOKABLE bool moveClip(const QString &clipId, qint64 inUs, const QString &trackId = {});
    /** Appends an empty track for the given media kind. */
    Q_INVOKABLE bool addTrack(const QString &kind);
    /** Moves a track one visible row within its media group. */
    Q_INVOKABLE bool moveTrack(const QString &trackId, int direction);
    /** Deletes a track, its own occurrences, and any links to them. */
    Q_INVOKABLE bool removeTrack(const QString &trackId);
    /** Saves a nonempty name that differs from every other displayed track name. */
    Q_INVOKABLE bool renameTrack(const QString &trackId, const QString &name);
    /** Sets whether a track contributes its content to the monitor and export. */
    Q_INVOKABLE bool setTrackOutputEnabled(const QString &trackId, bool enabled);
    /** Protects a track and its linked occurrences from timeline edits. */
    Q_INVOKABLE bool setTrackLocked(const QString &trackId, bool locked);
    /** Reports whether every selected or linked occurrence can be edited. */
    Q_INVOKABLE bool canEditClips(const QVariantList &selection) const;
    /** Returns the custom or numbered display name of a track. */
    Q_INVOKABLE QString trackName(const QString &trackId) const;
    /** Adds a marker at the given time or updates the identified marker. */
    Q_INVOKABLE bool saveMarker(const QString &markerId, qint64 timeUs, const QString &name);
    /** Removes the identified marker as one undoable edit. */
    Q_INVOKABLE bool removeMarker(const QString &markerId);
    /** Returns the legal positions and affected clips for an edge. */
    Q_INVOKABLE QVariantMap trimBounds(const QString &clipId, bool fromStart,
                                       const QVariantList &selection = {}) const;
    /** Trims an edge, applying the same delta to any companion sharing the edit. */
    Q_INVOKABLE bool trimClip(const QString &clipId, bool fromStart, qint64 timeUs,
                              const QVariantList &selection = {});
    /** Adds or updates a free-text subtitle and returns its ID after saving. */
    Q_INVOKABLE QString saveSubtitle(const QString &clipId, const QString &text, qint64 inUs, qint64 outUs);
    /** Adds parsed subtitle cues to a new track in one history operation. */
    Q_INVOKABLE bool importSubtitles(const QVariantList &cues);
    /** Saves the selected segmentation tab for the current recitation project. */
    Q_INVOKABLE bool setSegmentationMode(const QString &mode);
    /** Commits a reviewed segmentation to its original revision. */
    bool applyAlignment(const AlignmentProposal &proposal, bool replaceConflicts = false);
    /** Returns the word spans and stable edition for a Quran verse. */
    Q_INVOKABLE QVariantMap quranVerse(int surah, int ayah) const;
    /** Lists the chapter labels and lengths used by the Quran picker. */
    Q_INVOKABLE QVariantList quranChapters() const;
    /** Returns selectable words from the requested edition, defaulting to the historical corpus. */
    Q_INVOKABLE QVariantMap quranPickerVerse(int surah, int ayah, const QString &corpusVersion = {}) const;
    /** Lists the available unnumbered Quran recitation formulas. */
    Q_INVOKABLE QVariantList subtitleFormulas() const;
    /** Resolves the text displayed for a subtitle reference. */
    Q_INVOKABLE QString subtitleText(const QVariantMap &content) const;
    /** Returns the first subtitle track's end, or zero when it has no cues. */
    Q_INVOKABLE qint64 subtitleAppendStart() const;
    /** Returns the prospective track ID, a draft ID for a new lane, or empty for an invalid placement. */
    Q_INVOKABLE QString previewSubtitleTrack(qint64 inUs, qint64 outUs, const QString &selectedTrackId) const;
    /** Ends a new cue at the playhead, starting at the previous end or an explicit mark. */
    Q_INVOKABLE QString appendSubtitleContent(const QVariantMap &content, qint64 endUs, qint64 markedStartUs, const QString &selectedTrackId = {});
    /** Saves an existing or new text cue with validated content and timing. */
    Q_INVOKABLE QString saveSubtitleContent(const QString &clipId, const QVariantMap &content,
                                            qint64 inUs, qint64 outUs);
    /** Saves or removes the subtitle's free translation for one language. */
    Q_INVOKABLE bool setSubtitleTranslation(const QString &clipId, const QString &language, const QString &text);
    /** Checks whether the same playhead can split each selected or linked occurrence. */
    Q_INVOKABLE bool canSplitClips(const QVariantList &selection, qint64 atUs) const;
    /** Cuts the selected occurrences and creates new links between their right halves. */
    Q_INVOKABLE bool splitClips(const QVariantList &selection, qint64 atUs);
    /** Captures the selected occurrences and linked companions for later pasting. */
    Q_INVOKABLE QVariantMap copyClips(const QVariantList &selection) const;
    /** Inserts copied occurrences at the playhead in their original project. */
    Q_INVOKABLE QVariantList pasteClips(const QVariantMap &clipboard, qint64 atUs);
    /** Copies selected and linked clips to the playhead without overwriting existing clips. */
    Q_INVOKABLE QVariantList duplicateClips(const QVariantList &selection, qint64 atUs);
    /** Deletes an occurrence and its linked companion, if any. */
    Q_INVOKABLE bool removeClip(const QString &clipId);
    /** Deletes the selected occurrences and all of their linked companions. */
    Q_INVOKABLE bool removeClips(const QVariantList &selection);
    /** Returns the available link action for a selection, or an empty string. */
    Q_INVOKABLE QString clipLinkAction(const QVariantList &selection) const;
    /** Links the selection together or removes its existing common link. */
    Q_INVOKABLE bool toggleClipLink(const QVariantList &selection);
    /** Removes the occurrence's link while retaining its clips. */
    Q_INVOKABLE bool unlinkClip(const QString &clipId);
    /** Reports whether the clicked clip has editable subtitle bindings to remove. */
    Q_INVOKABLE bool canUnbindSubtitles(const QString &clipId) const;
    /** Detaches all subtitles of the clicked audio occurrence in one edit. */
    Q_INVOKABLE bool unbindSubtitles(const QString &clipId);
    /** Reports whether one selected audio clip can accept the selected subtitles. */
    Q_INVOKABLE bool canBindSubtitles(const QVariantList &selection) const;
    /** Attaches the selected subtitles to the selected audio clip in one edit. */
    Q_INVOKABLE bool bindSubtitles(const QVariantList &selection);
    /** Saves the previous state of the open project as a new revision. */
    Q_INVOKABLE bool undo();
    /** Saves the next previously undone state as a new revision. */
    Q_INVOKABLE bool redo();

signals:
    /** Notifies views when the project library changes. */
    void projectsChanged();
    /** Notifies views when the open project changes. */
    void currentProjectChanged();
    /** Notifies timeline and preview consumers when their project snapshot needs updating. */
    void projectContentChanged();
    /** Reports each failed operation or a cleared error. */
    void errorMessageChanged();
    /** Notifies views when importing starts or ends. */
    void importingChanged();
    /** Notifies views when available undo and redo operations change. */
    void historyChanged();

private:
    friend class MediaAcquisition;
    EditSession m_session;
    MediaImportJob m_import;
};
