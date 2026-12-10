pragma ComponentBehavior: Bound

import QtQuick
import "../TimelineGeometry.js" as TimelineGeometry
import ".."

QtObject {
    required property var timeline
    required property var preview
    required property TimelineInteraction interaction
    readonly property real playheadUs: preview.positionUs
    property real previousPlayheadUs: NaN
    property bool seekingInTimeline: false

    Component.onCompleted: previousPlayheadUs = playheadUs
    onPlayheadUsChanged: {
        const previousUs = previousPlayheadUs
        previousPlayheadUs = playheadUs
        if (!Number.isFinite(previousUs) || !timeline.visible || seekingInTimeline)
            return
        timeline.dataModel.review.visit(playheadUs)
        if (timeline.moving
                || timeline.dropGesture.draft || interaction.trimClipIds.length || timeline.width <= timeline.gutterWidth)
            return
        const x = TimelineGeometry.timeToPixels(playheadUs, timeline.pixelsPerSecond)
        scrollTo(preview.playing ? TimelineGeometry.playbackScrollX(x, timeline, timeline.Window.window?.width ?? timeline.width)
                                 : x - (zoomAnchor(previousUs) - timeline.gutterWidth))
    }

    /** @param {number} origin Horizontal offset to clamp to the scrollable range. */
    function scrollTo(origin) {
        timeline.contentX = Math.max(0, Math.min(timeline.contentWidth - timeline.width, origin))
    }

    /** Seeks without scrolling and counts an intentional visit even at the current position.
     * @param {number} timeUs The project time in microseconds.
     * @param {boolean} markReviewed Whether the seek should resolve a flagged subtitle.
     */
    function seekInTimeline(timeUs, markReviewed = true) {
        seekingInTimeline = true
        try {
            preview.seek(timeUs)
            if (markReviewed && timeline.visible)
                timeline.dataModel.review.visit(preview.positionUs)
        } finally {
            seekingInTimeline = false
        }
    }

    /** Scales the timeline while keeping the time under the pointer in place.
     * @param {number} factor The multiplier for the current scale.
     * @param {number} viewportX The horizontal anchor inside the timeline viewport.
     */
    function zoomTimeline(factor, viewportX) {
        const anchor = Math.max(timeline.gutterWidth, Math.min(timeline.width, viewportX))
        const timeUs = timeline.timeAt(timeline.contentX + anchor)
        setZoomAt(timeline.zoomLevel * factor, timeUs, anchor)
    }

    /** Routes unmodified keys while a track has timeline focus.
     * @param {KeyEvent} event The key press from the timeline.
     */
    function handleTrackKey(event) {
        if (event.modifiers !== Qt.NoModifier)
            return
        switch (event.key) {
        case Qt.Key_Up:
            moveSelectedTrack(-1)
            break
        case Qt.Key_Down:
            moveSelectedTrack(1)
            break
        default:
            return
        }
        event.accepted = true
    }

    /**
     * Scales and scrolls the viewport around a known project time.
     * @param {number} zoom The requested horizontal scale.
     * @param {number} timeUs The project time under the anchor, in microseconds.
     * @param {number} viewportX The horizontal anchor inside the timeline viewport.
     */
    function setZoomAt(zoom, timeUs, viewportX) {
        if (timeline.dropGesture.draft || interaction.trimClipIds.length)
            return
        const anchor = Math.max(timeline.gutterWidth, Math.min(timeline.width, viewportX))
        timeline.zoomLevel = Math.max(0.25, Math.min(16, zoom))
        const origin = TimelineGeometry.timeToPixels(timeUs, timeline.pixelsPerSecond) - (anchor - timeline.gutterWidth)
        scrollTo(origin)
    }

    /** Reveals a navigation point in the editable viewport.
     * @param {number} timeUs The project time in microseconds.
     * @param {boolean} markReviewed Whether the jump counts as a review.
     */
    function jumpToPoint(timeUs, markReviewed = true) {
        seekInTimeline(timeUs, markReviewed)
        const x = TimelineGeometry.timeToPixels(timeUs, timeline.pixelsPerSecond)
        const width = timeline.width - timeline.gutterWidth
        if (x < timeline.contentX || x > timeline.contentX + width)
            scrollTo(x - width / 2)
    }

    /**
     * Returns the playhead's viewport coordinate, or the editable viewport center if it is out of view.
     * @param {number} timeUs The playhead time in microseconds, defaulting to its current position.
     * @returns {number} The horizontal anchor in pixels.
     */
    function zoomAnchor(timeUs = playheadUs) {
        const offset = TimelineGeometry.timeToPixels(timeUs, timeline.pixelsPerSecond) - timeline.contentX
        const width = timeline.width - timeline.gutterWidth
        return timeline.gutterWidth + (offset >= 0 && offset < width ? offset : width / 2)
    }

    /**
     * Adds a track and scrolls only far enough to reveal its lane.
     * @param {string} kind Media kind of the new track.
     */
    function addTrack(kind) {
        if (!timeline.store.addTrack(kind))
            return
        const tracks = timeline.store.currentProject.tracks
        Qt.callLater(revealTrack, tracks[tracks.length - 1].id)
    }

    /**
     * Moves the selected lane within its group and keeps it in view.
     * @param {number} direction The visual lane offset, -1 or 1.
     */
    function moveSelectedTrack(direction) {
        const track = timeline.selection.selectedTrack
        if (track && !track.locked && timeline.store.moveTrack(track.id, direction))
            Qt.callLater(revealTrack, track.id)
    }

    /**
     * Scrolls only enough to reveal a lane in the displayed layout, including draft tracks.
     * @param {string} id The track to reveal after layout.
     */
    function revealTrack(id) {
        const lane = timeline.visualLanes.find(lane => lane.id === id)
        if (!lane)
            return
        const group = timeline.groupFor(lane.kind)
        const visibleY = Math.min(lane.top, Math.max(group.contentY, lane.bottom - group.height))
        group.contentY = Math.max(0, Math.min(visibleY, group.contentHeight - group.height))
    }
}
