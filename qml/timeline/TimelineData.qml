pragma ComponentBehavior: Bound

import QtQuick
import "../subtitles"

QtObject {
    id: data
    required property var store
    required property var project
    required property var assets
    required property var canvas
    property var subtitleDraft: null
    property string draftTrackId
    readonly property string draftText: subtitleDraft ? store.subtitleText?.(subtitleDraft) ?? "" : ""
    readonly property bool draftNeedsLane: Boolean(draftTrackId) && !lanes.some(lane => lane.id === draftTrackId)
    readonly property var clips: Array.from(project.clips || [])
    readonly property var links: Array.from(project.avLinks || [])
    readonly property var markers: Array.from(project.markers || [])
    readonly property real lastMarkerUs: markers.reduce((last, marker) => Math.max(last, marker.timeUs), 0)
    readonly property var assetsById: {
        const byId = Object.create(null)
        for (const asset of assets)
            byId[asset.id] = asset
        return byId
    }
    readonly property var clipsById: {
        const byId = Object.create(null)
        for (const clip of clips)
            byId[clip.id] = clip
        return byId
    }
    readonly property var clipsByTrack: {
        const byTrack = Object.create(null)
        for (const clip of clips) {
            if (!byTrack[clip.trackId])
                byTrack[clip.trackId] = []
            byTrack[clip.trackId].push(clip)
        }
        return byTrack
    }
    readonly property var lanes: makeLanes(project.tracks, null)
    readonly property SubtitleReviewSession review: SubtitleReviewSession {
        onVisited: clipId => data.store.markSubtitleReviewed(clipId)
        trackClips: data.clipsByTrack[data.project.quranTrackId] ?? []
    }

    /**
     * Uses the same track layout for the persisted timeline and a drop projection.
     * @param {Array<Object>} tracks Timeline tracks in manifest order.
     * @param {?Object} names Projected names by track ID, if available.
     * @returns {Array<Object>} Lanes in their on-screen order.
     */
    function makeLanes(tracks, names) {
        const named = Array.from(tracks || [], track => ({
            id: track.id, kind: track.kind, label: names?.[track.id] || store.trackName(track.id),
            outputEnabled: track.outputEnabled !== false, locked: Boolean(track.locked), quran: track.id === project.quranTrackId
        }))
        const subtitles = named.filter(track => track.kind === "subtitle").reverse()
        const video = named.filter(track => track.kind === "video").reverse()
        const audio = named.filter(track => track.kind === "audio")
        return (subtitles.length ? subtitles : [{ id: "", kind: "subtitle" }])
            .concat(video.length ? video : [{ id: "", kind: "video" }])
            .concat(audio.length ? audio : [{ id: "", kind: "audio" }])
    }

    /**
     * Formats project time in minutes and seconds, or as the full playhead timecode.
     * @param {number} timeUs Project time in microseconds.
     * @param {boolean} frames Whether to include the frame field.
     * @returns {string} A time label using padded fields.
     */
    function timeLabel(timeUs, frames) {
        const fps = canvas.fpsNum / canvas.fpsDen || 30
        const nominalFps = Math.max(1, Math.round(fps))
        // Frame stepping rounds the ideal timestamp to the nearest microsecond.
        const frame = frames ? Math.floor((timeUs + 0.5) * fps / 1000000) : 0
        const seconds = Math.floor(frames ? frame / nominalFps : timeUs / 1000000)
        const ss = String(seconds % 60).padStart(2, "0")
        const minutes = Math.floor(seconds / 60)
        if (!frames)
            return String(minutes).padStart(2, "0") + ":" + ss
        const hh = String(Math.floor(minutes / 60)).padStart(2, "0")
        const mm = String(minutes % 60).padStart(2, "0")
        const ff = String(frame % nominalFps).padStart(2, "0")
        return hh + ":" + mm + ":" + ss + ":" + ff
    }
    /**
     * Resolves the text shown for a committed or projected clip.
     * @param {Object} clip The project clip.
     * @returns {string} The subtitle text or media asset name.
     */
    function clipName(clip) {
        return clip.content?.kind && store.subtitleText
            ? store.subtitleText(clip.content) || qsTrId("editor.subtitle.unavailable")
            : clip.content?.text || assetsById[clip.assetId]?.name || ""
    }

    /**
     * Finds the duration of a clip's source stream.
     * @param {Object} clip The project clip.
     * @returns {number} The stream duration in microseconds, or zero when absent.
     */
    function sourceDuration(clip) {
        return assetsById[clip.assetId]?.streams?.find(stream => stream.index === clip.streamIndex)?.durationUs || 0
    }
}
