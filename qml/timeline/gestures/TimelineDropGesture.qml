pragma ComponentBehavior: Bound

import QtQuick
QtObject {
    id: dropGesture

    required property Flickable viewport
    required property var store
    readonly property string trackId: placement?.targetTrackId || ""
    readonly property real edgeSize: target.edgeSize
    readonly property var edgeAt: target.edgeAt
    readonly property var destinationAt: target.destinationAt
    readonly property var trackLayout: trackPreview ?? placement
    property var draft: null
    property var placement: null
    property var trackPreview: null
    readonly property TimelineDropHints hints: TimelineDropHints { gesture: dropGesture }
    readonly property TimelineDropTarget target: TimelineDropTarget {
        viewport: dropGesture.viewport
        trackPreview: dropGesture.trackPreview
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
        const point = Qt.point(contentPosition.x - viewport.contentX, contentPosition.y)
        return { sourceId, kinds, fromBin, positionUs: point.x < viewport.gutterWidth ? 0 : positionUs,
            allowNewTrack, selection, point }
    }

    /**
     * Updates the timeline preview for either kind of drag.
     * @param {Object} nextDraft Drop request from the current pointer.
     */
    function updateDraft(nextDraft) {
        draft = nextDraft
        refreshDraft()
    }

    /** @param {Object} request Drag metadata. @param {Object} destination Target lane or insertion edge.
     * @param {number} time Requested start. @returns {?Object} The projected tracks and occurrences. */
    function planAt(request, destination, time) {
        return request.transfer
            ? request.transfer.previewDrop(request.source, time, destination.trackId, destination.edge)
            : store.previewDrop(request.sourceId, request.fromBin, time, destination.trackId, destination.edge, request.selection)
    }

    /** Recalculates the projection after pointer movement or edge scrolling. */
    function refreshDraft() {
        const destination = destinationAt(draft.point, draft.kinds, draft.fromBin, draft.allowNewTrack)
        const plan = destination ? planAt(draft, destination, draft.positionUs) : null
        if (!trackPreview && !draft.fromBin && destination?.edge && plan?.tracks)
            trackPreview = { tracks: plan.tracks, trackNames: plan.trackNames,
                targetTrackId: plan.targetTrackId, edge: destination.edge }
        placement = plan?.tracks ? plan : null
    }

    /** Removes the uncommitted drop preview. */
    function clearDraft() {
        draft = null
        placement = null
        trackPreview = null
        viewport.groupFor("video").returnToBounds()
        viewport.groupFor("audio").returnToBounds()
    }

    /**
     * Applies the same placement rule used by the preview.
     * @param {Object} release Drop request at the final pointer position.
     */
    function commit(release) {
        const destination = destinationAt(release.point, release.kinds, release.fromBin, release.allowNewTrack)
        if (destination && release.transfer)
            release.transfer.acquireForDrop(release.source, release.positionUs, destination.trackId, destination.edge)
        else if (destination)
            store.dropOnTimeline(release.sourceId, release.fromBin, release.positionUs,
                destination.trackId, destination.edge, release.selection)
        clearDraft()
    }
    property Timer edgeScroll: Timer {
        interval: 20
        running: dropGesture.draft !== null
        repeat: true
        onTriggered: {
            const view = dropGesture.viewport
            const draft = dropGesture.draft
            const point = draft.point
            const group = view.groupAt(point.y)
            if (!group || point.x < 0 || point.x >= view.width
                || !group.lanes.some(lane => draft.kinds.includes(lane.kind)))
                return
            const edge = Math.min(group.height / 2, 20)
            const y = point.y - group.topInTimeline
            const step = y < edge ? -5 : y > group.height - edge ? 5 : 0
            const nextY = Math.max(0, Math.min(group.contentHeight - group.height, group.contentY + step))
            if (nextY !== group.contentY) {
                group.contentY = nextY
                dropGesture.refreshDraft()
            }
        }
    }
}
