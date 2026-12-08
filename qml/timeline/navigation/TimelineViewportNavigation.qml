pragma ComponentBehavior: Bound

import QtQuick
import "../TimelineGeometry.js" as TimelineGeometry
import ".."

QtObject {
    required property var timeline
    required property var preview
    required property TimelineInteraction interaction
    required property int rulerHeight
    /**
     * Scales the timeline while keeping the time under the pointer in place.
     * @param {number} factor The multiplier for the current scale.
     * @param {number} viewportX The horizontal anchor inside the timeline viewport.
     */
    function zoomTimeline(factor, viewportX) {
        const anchor = Math.max(timeline.gutterWidth, Math.min(timeline.width, viewportX))
        const timeUs = timeline.timeAt(timeline.contentX + anchor)
        setZoomAt(timeline.zoomLevel * factor, timeUs, anchor)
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
        timeline.contentX = Math.max(0, Math.min(timeline.contentWidth - timeline.width, origin))
    }

    /**
     * Seeks to a navigation point and brings it into the editable viewport.
     * @param {number} timeUs The project time in microseconds.
     */
    function jumpToPoint(timeUs) {
        preview.seek(timeUs)
        const x = TimelineGeometry.timeToPixels(timeUs, timeline.pixelsPerSecond)
        const width = timeline.width - timeline.gutterWidth
        if (x < timeline.contentX || x > timeline.contentX + width)
            timeline.contentX = Math.max(0, Math.min(timeline.contentWidth - timeline.width, x - width / 2))
    }

    /** Returns the visible playhead position, or the center of the editable viewport. */
    function zoomAnchor() {
        const x = timeline.gutterWidth + TimelineGeometry.timeToPixels(preview.positionUs, timeline.pixelsPerSecond) - timeline.contentX
        return x >= timeline.gutterWidth && x <= timeline.width ? x : (timeline.gutterWidth + timeline.width) / 2
    }

    /**
     * Adds a track and scrolls only far enough to reveal its lane.
     * @param {string} kind Media kind of the new track.
     */
    function addTrack(kind) {
        if (!timeline.store.addTrack(kind))
            return
        const tracks = timeline.store.currentProject.tracks
        const trackId = tracks[tracks.length - 1].id
        Qt.callLater(() => {
            const row = timeline.dataModel.lanes.findIndex(lane => lane.id === trackId)
            if (row < 0)
                return
            const top = rulerHeight + row * timeline.trackHeight
            const bottom = top + timeline.trackHeight
            const visibleY = Math.min(top, Math.max(timeline.contentY, bottom - timeline.height))
            timeline.contentY = Math.max(0, Math.min(visibleY, timeline.contentHeight - timeline.height))
        })
    }
}
