pragma ComponentBehavior: Bound

import QtQuick
import "TimelineGeometry.js" as TimelineGeometry
import "gestures"

QtObject {
    required property var store
    required property var preview
    required property bool snapEnabled
    required property var timeline
    required property TimelineDropGesture movingClips
    required property TimelineData dataModel
    required property TimelineSelection selection
    property int editEdge: 0
    property real editOffsetUs: 0
    property var trimClipIds: []

    /**
     * Finds the nearby playhead or clip edge in the allowed range of a gesture.
     * @param {number} timeUs The unsnapped project time.
     * @param {Array<string>} ignored Occurrences being edited together.
     * @param {number} minimumUs The earliest legal time.
     * @param {number} maximumUs The latest legal time.
     * @returns {number} The snapped time, or the original time outside the snapping distance.
     */
    function snapTime(timeUs, ignored, minimumUs = 0, maximumUs = Number.MAX_SAFE_INTEGER) {
        if (!snapEnabled)
            return timeUs
        let nearest = timeUs
        let bestDistance = TimelineGeometry.pixelsToTime(6, timeline.pixelsPerSecond)
        const playhead = preview.positionUs
        if (playhead >= minimumUs && playhead <= maximumUs && Math.abs(playhead - timeUs) < bestDistance) {
            nearest = playhead
            bestDistance = Math.abs(playhead - timeUs)
        }
        for (const clip of dataModel.clips) {
            if (ignored.includes(clip.id))
                continue
            for (const edge of [clip.inUs, clip.outUs]) {
                const distance = Math.abs(edge - timeUs)
                if (edge >= minimumUs && edge <= maximumUs && distance < bestDistance) {
                    nearest = edge
                    bestDistance = distance
                }
            }
        }
        return nearest
    }

    /**
     * Converts a bin drag into the same request used for a clip move.
     * @param {Object} asset Bin media and stream metadata.
     * @param {point} scenePosition Pointer position in the window.
     * @param {?Object} transfer Acquisition service for a gallery item.
     * @returns {Object} The drop request.
     */
    function assetRequest(asset, scenePosition, transfer = null) {
        const position = timeline.contentItem.mapFromItem(null, scenePosition.x, scenePosition.y)
        const kinds = transfer ? ["video"] : Array.from(asset.streams || [], stream => stream.kind)
        const request = movingClips.request(transfer ? asset.sourceId : asset.id, kinds, true,
            snapTime(timeline.timeAt(position.x), []), position, true)
        return transfer ? Object.assign(request, { source: asset, transfer }) : request
    }

    /**
     * Shows the eventual placement of a dragged media item.
     * @param {Object} asset Bin media and stream metadata.
     * @param {point} scenePosition Pointer position in the window.
     */
    function previewAssetDrop(asset, scenePosition, transfer = null) {
        movingClips.updateDraft(assetRequest(asset, scenePosition, transfer))
    }

    /**
     * Commits the asset drop if the release is inside the timeline.
     * @param {string|Object} source Bin asset ID or gallery item.
     * @param {point} scenePosition Release position in the window.
     */
    function dropAsset(source, scenePosition, transfer = null) {
        const asset = transfer ? source : dataModel.assetsById[source]
        if (asset)
            movingClips.commit(assetRequest(asset, scenePosition, transfer))
        else
            movingClips.clearDraft()
    }

    /** Clears the timeline overlay when the bin drag is canceled. */
    function cancelAssetDrop() { movingClips.clearDraft() }

    /**
     * Uses the same snapped start and selection for move preview and release.
     * @param {Object} clip The clip under the pointer.
     * @param {string} kind The kind of the clip's track.
     * @param {number} deltaUs The horizontal drag displacement in microseconds.
     * @param {point} position The pointer position in timeline content.
     * @param {boolean} movedVertically Whether to allow a new track.
     * @returns {Object} The drop request.
     */
    function clipRequest(clip, kind, deltaUs, position, movedVertically) {
        return movingClips.request(clip.id, [kind], false,
            snapTime(clip.inUs + deltaUs, Object.keys(selection.selectedById)), position, movedVertically, selection.clipIds)
    }

    /**
     * Shows the pending placement or trim for the current gesture.
     * @param {Object} clip The clip under the pointer.
     * @param {string} kind The kind of the clip's track.
     * @param {number} edge The trim edge, or zero for a move.
     * @param {number} deltaUs The drag displacement in microseconds.
     * @param {point} position The pointer position in timeline content.
     * @param {boolean} movedVertically Whether to allow a new track.
     * @param {Array<string>} clipIds The occurrences in a linked trim.
     */
    function updateClip(clip, kind, edge, deltaUs, position, movedVertically, clipIds) {
        if (edge === 0)
            movingClips.updateDraft(clipRequest(clip, kind, deltaUs, position, movedVertically))
        else {
            editEdge = edge
            trimClipIds = Array.from(clipIds)
            editOffsetUs = deltaUs
        }
    }

    /** Clears the pending placement and trim after the gesture. */
    function finishClip() {
        movingClips.clearDraft()
        editOffsetUs = 0
        trimClipIds = []
    }

    /**
     * Commits the final placement or trim using the current project revision.
     * @param {Object} clip The clip under the pointer.
     * @param {string} kind The kind of the clip's track.
     * @param {number} edge The trim edge, or zero for a move.
     * @param {number} deltaUs The drag displacement in microseconds.
     * @param {point} position The pointer position in timeline content.
     * @param {boolean} movedVertically Whether to allow a new track.
     */
    function commitClip(clip, kind, edge, deltaUs, position, movedVertically) {
        if (edge === 0)
            movingClips.commit(clipRequest(clip, kind, deltaUs, position, movedVertically))
        else
            store.trimClip(clip.id, edge < 0, (edge < 0 ? clip.inUs : clip.outUs) + deltaUs, selection.clipIds)
    }
}
