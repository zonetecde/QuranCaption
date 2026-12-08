pragma ComponentBehavior: Bound

import QtQuick
QtObject {
    id: dropGesture

    required property Flickable viewport
    required property var store
    required property var lanes
    required property int rulerHeight
    required property int trackHeight
    required property int gutterWidth
    readonly property string trackId: placement?.targetTrackId || ""
    property var draft: null
    property var placement: null

    /**
     * Finds the insertion edge of any compatible track group.
     * @param {number} contentY Pointer height in the timeline content.
     * @param {Array<string>} kinds Compatible track kinds.
     * @param {boolean} fromBin Whether to use the media bin's insertion zones.
     * @returns {string} A track kind and edge, or an empty string.
     */
    function edgeAt(contentY, kinds, fromBin) {
        const edgeSize = Math.min(10, trackHeight / 3)
        for (const kind of ["subtitle", "video", "audio"]) {
            if (!kinds.includes(kind))
                continue
            const first = lanes.findIndex(lane => lane.kind === kind)
            const end = first + lanes.filter(lane => lane.kind === kind).length
            const top = rulerHeight + first * trackHeight
            const bottom = rulerHeight + end * trackHeight
            const aboveStart = fromBin ? (kind === "video" ? rulerHeight : top)
                : (first === 0 ? 0 : top - edgeSize)
            if (contentY >= aboveStart && contentY < top + edgeSize)
                return kind + "Above"
            if ((!fromBin || kind === "audio") && contentY >= bottom - edgeSize
                && (end === lanes.length || contentY < bottom + edgeSize))
                return kind + "Below"
        }
        return ""
    }

    /**
     * Maps a pointer to a compatible lane or to an edge that can create a track.
     * @param {point} point Pointer position in the viewport.
     * @param {Array<string>} kinds Stream kinds available for the source.
     * @param {boolean} fromBin Whether an asset is being inserted.
     * @param {boolean} allowNewTrack Whether the pointer can propose an edge lane.
     * @returns {?Object} The drop track and optional edge, or null outside the timeline.
     */
    function destinationAt(point, kinds, fromBin, allowNewTrack) {
        if (point.x < gutterWidth || point.x >= viewport.width || point.y < 0 || point.y >= viewport.height)
            return null
        const contentY = point.y + viewport.contentY
        if (fromBin && contentY < rulerHeight)
            return { trackId: "", edge: "" }
        const edge = allowNewTrack ? edgeAt(contentY, kinds, fromBin) : ""
        if (edge)
            return { trackId: "", edge }
        const lane = lanes[Math.floor((contentY - rulerHeight) / trackHeight)]
        if (!lane || lane.locked || !kinds.includes(lane.kind))
            return null
        if (lane.id)
            return { trackId: lane.id, edge: "" }
        return { trackId: "", edge: lane.kind + (lane.kind === "audio" ? "Below" : "Above") }
    }

    /**
     * Builds a drop request using the cursor's viewport position.
     * @param {string} sourceId Clip or asset ID.
     * @param {Array<string>} kinds Compatible track kinds.
     * @param {boolean} fromBin Whether the source is an asset.
     * @param {number} positionUs Requested timeline start.
     * @param {point} contentPosition Pointer position including scroll.
     * @param {boolean} allowNewTrack Whether the drag moved into an edge lane.
     * @param {Array<string>} selection The selected clip IDs for a clip move.
     * @returns {Object} The drop request used for both planning and commit.
     */
    function request(sourceId, kinds, fromBin, positionUs, contentPosition, allowNewTrack, selection = []) {
        return { sourceId, kinds, fromBin, positionUs, allowNewTrack, selection,
            point: Qt.point(contentPosition.x - viewport.contentX, contentPosition.y - viewport.contentY) }
    }

    /**
     * Updates the timeline preview for either kind of drag.
     * @param {Object} nextDraft Drop request from the current pointer.
     */
    function updateDraft(nextDraft) {
        draft = nextDraft
        refreshDraft()
    }

    /** Recalculates the projection after pointer movement or edge scrolling. */
    function refreshDraft() {
        const destination = destinationAt(draft.point, draft.kinds, draft.fromBin, draft.allowNewTrack)
        const plan = destination ? store.previewDrop(draft.sourceId, draft.fromBin, draft.positionUs,
            destination.trackId, destination.edge, draft.selection) : null
        placement = plan?.tracks ? plan : null
    }

    /** Removes the uncommitted drop preview. */
    function clearDraft() {
        draft = null
        placement = null
        viewport.returnToBounds()
    }

    /**
     * Applies the same placement rule used by the preview.
     * @param {Object} release Drop request at the final pointer position.
     */
    function commit(release) {
        const destination = destinationAt(release.point, release.kinds, release.fromBin, release.allowNewTrack)
        if (destination)
            store.dropOnTimeline(release.sourceId, release.fromBin, release.positionUs,
                destination.trackId, destination.edge, release.selection)
        clearDraft()
    }
    property Timer edgeScroll: Timer {
        interval: 20
        running: dropGesture.draft !== null
        repeat: true
        onTriggered: {
            const edge = Math.min(dropGesture.trackHeight / 2, 20)
            const view = dropGesture.viewport
            const pointerY = dropGesture.draft.point.y
            const step = pointerY < edge ? -5 : pointerY > view.height - edge ? 5 : 0
            if (!step || pointerY < 0 || pointerY >= view.height
                || dropGesture.draft.point.x < dropGesture.gutterWidth
                || dropGesture.draft.point.x >= view.width)
                return
            const nextY = Math.max(0, Math.min(view.contentHeight - view.height, view.contentY + step))
            if (nextY !== view.contentY) {
                view.contentY = nextY
                dropGesture.refreshDraft()
            }
        }
    }
}
