pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "TimelineGeometry.js" as TimelineGeometry
import "clips"
import "gestures"

Item {
    id: movePreview

    required property Flickable viewport
    required property TimelineDropGesture gesture
    required property TimelineData dataModel
    required property var theme
    required property var visualLanes
    required property var media
    required property int rulerHeight
    required property int trackHeight
    required property int gutterWidth
    required property real pixelsPerSecond

    readonly property var placement: gesture.placement
    readonly property var projected: Array.from(placement?.clips || [])
    readonly property var addedLanes: placement ? visualLanes.filter(
        lane => lane.id && !dataModel.lanes.some(existing => existing.id === lane.id)) : []
    readonly property var projectedById: {
        const byId = Object.create(null)
        for (const clip of projected)
            byId[clip.id] = clip
        return byId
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
            model: movePreview.projected.filter(clip => movePreview.changed(movePreview.dataModel.clipsById[clip.id], clip))
            ClipVisual {
                id: ghost
                required property var modelData
                readonly property int row: movePreview.visualLanes.findIndex(lane => lane.id === modelData.trackId)
                readonly property bool moving: Array.from(movePreview.placement?.movingIds || []).includes(modelData.id)
                objectName: "movePreview-" + modelData.id
                visible: row >= 0
                x: -movePreview.viewport.contentX + TimelineGeometry.timeToPixels(modelData.inUs, pixelsPerSecond)
                y: movePreview.rulerHeight + row * movePreview.trackHeight + 3
                height: movePreview.trackHeight - 6
                color: moving ? Qt.darker(movePreview.theme.accent, 2.45) : movePreview.theme.elevated
                border.color: moving ? movePreview.theme.accent : movePreview.theme.muted
                border.width: moving ? 2 : 1

                clipData: modelData
                kind: movePreview.visualLanes[row]?.kind || ""
                theme: movePreview.theme
                assetName: movePreview.dataModel.clipName(modelData)
                sourceDurationUs: movePreview.dataModel.sourceDuration(modelData)
                timelineMedia: movePreview.media
                clipStartUs: modelData.inUs
                clipEndUs: modelData.outUs
                sourceStartUs: modelData.sourceInUs || 0
                viewportStartUs: TimelineGeometry.pixelsToTime(movePreview.viewport.contentX, pixelsPerSecond)
                viewportEndUs: TimelineGeometry.pixelsToTime(movePreview.viewport.contentX
                    + movePreview.width - movePreview.gutterWidth, pixelsPerSecond)
                pixelsPerSecond: movePreview.pixelsPerSecond
                mediaInViewport: kind !== "subtitle" && visible
                allowMediaRequests: Boolean(movePreview.gesture.draft?.fromBin) && moving
                labelMargin: 6
            }
        }
    }
}
