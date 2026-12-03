pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Item {
    id: movePreview

    required property Flickable viewport
    required property var store
    required property var theme
    required property var lanes
    required property var visualLanes
    required property var clipsById
    required property var assetsById
    required property var media
    required property int rulerHeight
    required property int trackHeight
    required property int gutterWidth
    required property real pixelsPerSecond

    readonly property string trackId: placement?.targetTrackId || ""
    readonly property var projected: Array.from(placement?.clips || [])
    readonly property var addedLanes: placement ? visualLanes.filter(
        lane => lane.id && !lanes.some(existing => existing.id === lane.id)) : []
    readonly property var projectedById: {
        const byId = Object.create(null)
        for (const clip of projected)
            byId[clip.id] = clip
        return byId
    }

    property var draft: null
    property var placement: null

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
        if (contentY < rulerHeight)
            return fromBin ? { trackId: "", edge: "" } : null
        const edgeSize = Math.min(10, trackHeight / 3)
        const videoTop = rulerHeight + lanes.findIndex(lane => lane.kind === "video") * trackHeight
        if (allowNewTrack && kinds.includes("video") && contentY < videoTop + edgeSize)
            return { trackId: "", edge: "videoAbove" }
        if (allowNewTrack && kinds.includes("audio")) {
            const audioTop = rulerHeight + lanes.findIndex(lane => lane.kind === "audio") * trackHeight
            const audioBottom = rulerHeight + lanes.length * trackHeight
            if (contentY >= audioTop - (fromBin ? 0 : edgeSize) && contentY < audioTop + edgeSize)
                return { trackId: "", edge: "audioAbove" }
            if (contentY >= audioBottom - edgeSize)
                return { trackId: "", edge: "audioBelow" }
        }
        const lane = lanes[Math.floor((contentY - rulerHeight) / trackHeight)]
        if (!lane || lane.locked || !kinds.includes(lane.kind))
            return null
        if (lane.id)
            return { trackId: lane.id, edge: "" }
        return { trackId: "", edge: lane.kind === "video" ? "videoAbove" : "audioBelow" }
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

    /**
     * Identifies changes in on-screen geometry or source offset.
     * @param {Object} clip The prior occurrence.
     * @param {Object} candidate The projected occurrence.
     * @returns {boolean} Whether the original must give way to the projected clip.
     */
    function changed(clip, candidate) {
        return !clip || !candidate || clip.trackId !== candidate.trackId || clip.inUs !== candidate.inUs
            || clip.outUs !== candidate.outUs || clip.sourceInUs !== candidate.sourceInUs
    }

    /**
     * Indicates when the drop draft replaces an original clip.
     * @param {Object} clip The occurrence in the committed project.
     * @returns {boolean} Whether to hide its visuals while retaining its pointer grab.
     */
    function hides(clip) {
        return Boolean(placement) && changed(clip, projectedById[clip.id])
    }

    Timer {
        interval: 20
        running: movePreview.draft !== null
        repeat: true
        onTriggered: {
            const edge = Math.min(movePreview.trackHeight / 2, 20)
            const view = movePreview.viewport
            const pointerY = movePreview.draft.point.y
            const step = pointerY < edge ? -5 : pointerY > view.height - edge ? 5 : 0
            if (!step || pointerY < 0 || pointerY >= view.height
                || movePreview.draft.point.x < movePreview.gutterWidth
                || movePreview.draft.point.x >= view.width)
                return
            const nextY = Math.max(0, Math.min(view.contentHeight - view.height, view.contentY + step))
            if (nextY !== view.contentY) {
                view.contentY = nextY
                movePreview.refreshDraft()
            }
        }
    }

    Repeater {
        model: movePreview.addedLanes
        Rectangle {
            id: addedTrack
            required property var modelData
            readonly property int row: movePreview.visualLanes.findIndex(lane => lane.id === modelData.id)
            objectName: "dropPreviewTrack-" + modelData.id
            y: movePreview.rulerHeight + row * movePreview.trackHeight
            width: movePreview.width
            height: movePreview.trackHeight
            color: movePreview.theme.surface
            border.color: movePreview.theme.accent

            Label {
                anchors.verticalCenter: parent.verticalCenter
                leftPadding: 8
                rightPadding: 4
                width: movePreview.gutterWidth
                elide: Text.ElideRight
                color: movePreview.theme.accent
                text: qsTrId("editor.timeline.newTrack").arg(addedTrack.modelData.label)
            }
        }
    }

    Item {
        x: movePreview.gutterWidth
        width: Math.max(0, movePreview.width - x)
        height: movePreview.height
        clip: true

        Repeater {
            model: movePreview.projected.filter(clip => movePreview.changed(movePreview.clipsById[clip.id], clip))

            Rectangle {
                id: ghost
                required property var modelData
                readonly property int row: movePreview.visualLanes.findIndex(lane => lane.id === modelData.trackId)
                readonly property bool moving: Array.from(movePreview.placement?.movingIds || []).includes(modelData.id)
                readonly property string kind: movePreview.visualLanes[row]?.kind || ""
                readonly property var asset: movePreview.assetsById[modelData.assetId]
                readonly property real sourceDurationUs: asset?.streams?.find(
                    stream => stream.index === modelData.streamIndex)?.durationUs || 0
                objectName: "movePreview-" + modelData.id
                visible: row >= 0
                x: -movePreview.viewport.contentX + modelData.inUs * movePreview.pixelsPerSecond / 1000000
                y: movePreview.rulerHeight + row * movePreview.trackHeight + 3
                width: Math.max(3, (modelData.outUs - modelData.inUs) * movePreview.pixelsPerSecond / 1000000)
                height: movePreview.trackHeight - 6
                radius: 4
                clip: true
                color: moving ? Qt.darker(movePreview.theme.accent, 2.45) : movePreview.theme.elevated
                border.color: moving ? movePreview.theme.accent : movePreview.theme.muted
                border.width: moving ? 2 : 1

                TimelineClipMedia {
                    anchors.fill: parent
                    anchors.margins: 2
                    media: movePreview.media
                    kind: ghost.kind
                    assetId: ghost.modelData.assetId || ""
                    sourceStartUs: ghost.modelData.sourceInUs || 0
                    sourceDurationUs: ghost.sourceDurationUs
                    clipStartUs: ghost.modelData.inUs
                    clipEndUs: ghost.modelData.outUs
                    viewportStartUs: movePreview.viewport.contentX * 1000000 / pixelsPerSecond
                    viewportEndUs: (movePreview.viewport.contentX + movePreview.width - movePreview.gutterWidth) * 1000000 / pixelsPerSecond
                    pixelsPerSecond: movePreview.pixelsPerSecond
                    waveformColor: movePreview.theme.accent
                    inViewport: ghost.kind !== "subtitle" && ghost.visible
                    allowRequests: Boolean(movePreview.draft?.fromBin) && ghost.moving
                }

                Label {
                    anchors.top: parent.top
                    anchors.topMargin: 1
                    anchors.left: parent.left
                    anchors.leftMargin: 6
                    width: Math.max(0, Math.min(implicitWidth, ghost.width - 12))
                    leftPadding: 3
                    rightPadding: 3
                    elide: Text.ElideRight
                    font.pixelSize: 11
                    color: movePreview.theme.text
                    textFormat: Text.PlainText
                    text: ghost.modelData.content?.kind && movePreview.store.subtitleText
                        ? movePreview.store.subtitleText(ghost.modelData.content) || qsTrId("editor.subtitle.unavailable")
                        : ghost.modelData.content?.text || ghost.asset?.name || ""
                    background: Rectangle { color: Qt.rgba(0.04, 0.06, 0.08, 0.7); radius: 2 }
                }
            }
        }
    }
}
