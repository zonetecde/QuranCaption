#include "ProjectStore.h"
#include "timeline/edit/DropCommands.h"
#include "timeline/edit/TrackPlacement.h"
#include "timeline/tracks/TrackCommands.h"
#include "timeline/markers/MarkerCommands.h"
#include "timeline/edit/ClipTrim.h"
#include "subtitles/edit/SubtitleCommands.h"
#include "subtitles/edit/SubtitleImport.h"
#include "subtitles/edit/SubtitleTranslations.h"
#include "timeline/edit/ClipSplit.h"
#include "timeline/edit/ClipCommands.h"
#include "timeline/edit/ClipClipboard.h"
#include "timeline/edit/LinkCommands.h"

bool ProjectStore::insertAsset(const QString &assetId, qint64 atUs)
{ return ProjectData::insertAsset(m_session, assetId, atUs); }

QVariantMap ProjectStore::previewDrop(const QString &sourceId, bool fromBin, qint64 atUs,
                                      const QString &trackId, const QString &newTrack, const QVariantList &selection) const
{ return ProjectData::previewDrop(m_session, sourceId, fromBin, atUs, trackId, newTrack, selection); }

bool ProjectStore::dropOnTimeline(const QString &sourceId, bool fromBin, qint64 atUs,
                                  const QString &trackId, const QString &newTrack, const QVariantList &selection)
{ return ProjectData::dropOnTimeline(m_session, sourceId, fromBin, atUs, trackId, newTrack, selection); }

QVariantList ProjectStore::previewMove(const QString &clipId, qint64 inUs, const QString &trackId) const
{ return ProjectData::previewMove(m_session, clipId, inUs, trackId); }

bool ProjectStore::moveClip(const QString &clipId, qint64 inUs, const QString &trackId)
{ return ProjectData::moveClip(m_session, clipId, inUs, trackId); }

bool ProjectStore::addTrack(const QString &kind)
{ return ProjectData::addTrack(m_session, kind); }

bool ProjectStore::moveTrack(const QString &trackId, int direction)
{ return ProjectData::moveTrack(m_session, trackId, direction); }

bool ProjectStore::removeTrack(const QString &trackId)
{ return ProjectData::removeTrack(m_session, trackId); }

bool ProjectStore::renameTrack(const QString &trackId, const QString &name)
{ return ProjectData::renameTrack(m_session, trackId, name); }

bool ProjectStore::setTrackOutputEnabled(const QString &trackId, bool enabled)
{ return ProjectData::setTrackOutputEnabled(m_session, trackId, enabled); }

bool ProjectStore::setTrackLocked(const QString &trackId, bool locked)
{ return ProjectData::setTrackLocked(m_session, trackId, locked); }

QString ProjectStore::trackName(const QString &trackId) const
{ return ProjectData::trackName(m_session, trackId); }

bool ProjectStore::saveMarker(const QString &markerId, qint64 timeUs, const QString &name)
{ return ProjectData::saveMarker(m_session, markerId, timeUs, name); }

bool ProjectStore::removeMarker(const QString &markerId)
{ return ProjectData::removeMarker(m_session, markerId); }

QVariantMap ProjectStore::trimBounds(const QString &clipId, bool fromStart, const QVariantList &selection) const
{ return ProjectData::trimBounds(m_session, clipId, fromStart, selection); }

bool ProjectStore::trimClip(const QString &clipId, bool fromStart, qint64 timeUs, const QVariantList &selection)
{ return ProjectData::trimClip(m_session, clipId, fromStart, timeUs, selection); }

QString ProjectStore::saveSubtitle(const QString &clipId, const QString &text, qint64 inUs, qint64 outUs)
{ return ProjectData::saveSubtitle(m_session, clipId, text, inUs, outUs); }

qint64 ProjectStore::subtitleAppendStart() const
{ return ProjectData::subtitleAppendStart(m_session); }

QString ProjectStore::previewSubtitleTrack(qint64 inUs, qint64 outUs, const QString &selectedTrackId) const
{
    const auto project = currentProject();
    if (project.isEmpty() || inUs < 0 || outUs <= inUs)
        return {};
    auto tracks = project.value("tracks").toList();
    const auto id = ProjectData::availableTrack(tracks, project.value("clips").toList(), "subtitle",
                                                inUs, outUs, selectedTrackId, {}, "draft-subtitle-track");
    return selectedTrackId.isEmpty() || id == selectedTrackId ? id : QString{};
}

QString ProjectStore::appendSubtitleContent(const QVariantMap &content, qint64 endUs, qint64 markedStartUs, const QString &selectedTrackId)
{ return ProjectData::appendSubtitleContent(m_session, content, endUs, markedStartUs, selectedTrackId); }

QString ProjectStore::saveSubtitleContent(const QString &clipId, const QVariantMap &content, qint64 inUs, qint64 outUs)
{ return ProjectData::saveSubtitleContent(m_session, clipId, content, inUs, outUs); }

bool ProjectStore::importSubtitles(const QVariantList &cues)
{ return ProjectData::importSubtitles(m_session, cues); }

bool ProjectStore::setSubtitleTranslation(const QString &clipId, const QString &language, const QString &text)
{ return ProjectData::setSubtitleTranslation(m_session, clipId, language, text); }

bool ProjectStore::canSplitClips(const QVariantList &selection, qint64 atUs) const
{ return ProjectData::canSplitClips(m_session, selection, atUs); }

bool ProjectStore::splitClips(const QVariantList &selection, qint64 atUs)
{ return ProjectData::splitClips(m_session, selection, atUs); }

bool ProjectStore::canEditClips(const QVariantList &selection) const
{ return ProjectData::canEditClips(m_session, selection); }

bool ProjectStore::removeClip(const QString &clipId)
{ return ProjectData::removeClip(m_session, clipId); }

bool ProjectStore::removeClips(const QVariantList &selection)
{ return ProjectData::removeClips(m_session, selection); }

QVariantMap ProjectStore::copyClips(const QVariantList &selection) const
{ return ProjectData::copyClips(m_session, selection); }

QVariantList ProjectStore::pasteClips(const QVariantMap &clipboard, qint64 atUs)
{ return ProjectData::pasteClips(m_session, clipboard, atUs); }

QVariantList ProjectStore::duplicateClips(const QVariantList &selection, qint64 atUs)
{ return ProjectData::duplicateClips(m_session, selection, atUs); }

QString ProjectStore::clipLinkAction(const QVariantList &selection) const
{ return ProjectData::clipLinkAction(m_session, selection); }

bool ProjectStore::toggleClipLink(const QVariantList &selection)
{ return ProjectData::toggleClipLink(m_session, selection); }

bool ProjectStore::unlinkClip(const QString &clipId)
{ return ProjectData::unlinkClip(m_session, clipId); }
