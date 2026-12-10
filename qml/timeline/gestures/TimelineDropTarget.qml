pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    required property Flickable viewport
    property var trackPreview
    readonly property real edgeSize: Math.min(10, viewport.trackHeight / 3)

    /** @param {Object} lane Candidate track. @param {Array<string>} kinds Source kinds. @returns {boolean} */
    function acceptsLane(lane, kinds) {
        return !lane.locked && kinds.includes(lane.kind)
    }

    /** @param {Object} lane Track or placeholder. @returns {string} Creation edge for a placeholder lane. */
    function creationEdge(lane) {
        return lane.id ? "" : lane.kind + (lane.kind === "audio" ? "Below" : "Above")
    }

    /** @param {point} point Viewport coordinates. @returns {boolean} Whether the pointer is over the timeline. */
    function containsPoint(point) {
        return point.x >= 0 && point.x < viewport.width && point.y >= 0 && point.y < viewport.height
    }

    /**
     * Finds the insertion edge of any compatible track group.
     * @param {number} contentY Pointer height in the timeline content.
     * @param {Array<Object>} lanes Committed lanes inside the targeted scroll pane.
     * @param {Array<string>} kinds Compatible track kinds.
     * @param {boolean} fromBin Whether to use the media bin's insertion zones.
     * @returns {string} A track kind and edge, or an empty string.
     */
    function edgeAt(contentY, lanes, kinds, fromBin) {
        for (const kind of ["subtitle", "video", "audio"]) {
            if (!kinds.includes(kind))
                continue
            const first = lanes.findIndex(lane => lane.kind === kind)
            if (first < 0)
                continue
            const end = first + lanes.filter(lane => lane.kind === kind).length
            const top = lanes[first].top
            const bottom = lanes[end - 1].bottom
            const aboveStart = fromBin ? (kind === "video" ? 0 : top)
                : (first === 0 ? -viewport.rulerHeight : top - edgeSize)
            if (contentY >= aboveStart && contentY < top + edgeSize)
                return kind + "Above"
            if ((!fromBin || kind === "audio") && contentY >= bottom - edgeSize
                && (end === lanes.length || contentY < bottom + edgeSize))
                return kind + "Below"
        }
        return ""
    }

    /**
     * Maps the pointer to the visible track or the edge that first opened the preview.
     * @param {point} point Pointer position in the viewport.
     * @param {Array<string>} kinds Stream kinds available for the source.
     * @param {boolean} fromBin Whether an asset is being inserted.
     * @param {boolean} allowNewTrack Whether the pointer can propose an edge lane.
     * @returns {?Object} The drop track and optional edge, or null outside the timeline.
     */
    function destinationAt(point, kinds, fromBin, allowNewTrack) {
        if (!containsPoint(point))
            return null
        const overRuler = point.y < viewport.rulerHeight
        const overHeader = point.x < viewport.gutterWidth
        if (overRuler && overHeader)
            return null
        if (overRuler && fromBin)
            return { trackId: "", edge: "" }
        const group = overRuler ? viewport.groupFor("video") : viewport.groupAt(point.y)
        if (!group || (overRuler && group.contentY > 0))
            return null
        const contentY = point.y - group.topInTimeline + group.contentY
        const edge = allowNewTrack && !overHeader ? edgeAt(contentY, group.lanes, kinds, fromBin) : ""
        if (edge && (!trackPreview || edge === trackPreview.edge))
            return { trackId: "", edge }
        const lanes = trackPreview ? group.visualLanes : group.lanes
        const lane = lanes.find(lane => contentY >= lane.top && contentY < lane.bottom)
        if (!lane || !acceptsLane(lane, kinds))
            return null
        if (lane.id === trackPreview?.targetTrackId)
            return { trackId: "", edge: trackPreview.edge }
        return { trackId: lane.id || "", edge: creationEdge(lane) }
    }
}
