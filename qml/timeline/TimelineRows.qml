pragma ComponentBehavior: Bound

import QtQuick
import "gestures"
Column {
    id: rows
    required property var timeline
    required property var store
    required property var theme
    required property bool compact
    required property string symbolFont
    required property var timelineMedia
    required property var visualLanes
    readonly property int rulerHeight: ruler.height
    required property real nextSubtitleStartUs
    required property real rangeInUs
    required property real rangeOutUs
    required property TimelineData dataModel
    required property TimelineSelection selection
    required property TimelineInteraction interaction
    required property TimelineMovePreview movePreview
    required property TimelineContextMenus contextMenus

    signal renameStarted(TimelineTrackHeader header)
    signal focusRequested()
    width: timeline.contentWidth
    /** @returns {?TimelineTrackHeader} The current delegate for the selected track. */
    function selectedTrackHeader() {
        const index = dataModel.lanes.findIndex(lane => lane.id === selection.trackId)
        return trackRows.itemAt(index)?.header
    }
    TimelineRuler {
        id: ruler
        width: rows.timeline.contentWidth
        theme: rows.theme
        compact: rows.compact
        scrollX: rows.timeline.contentX
        viewportWidth: rows.timeline.width
        gutterWidth: rows.timeline.gutterWidth
        pixelsPerSecond: rows.timeline.pixelsPerSecond
        markers: rows.dataModel.markers
        formatTime: rows.dataModel.timeLabel
        nextSubtitleStartUs: rows.nextSubtitleStartUs
        rangeInUs: rows.rangeInUs
        rangeOutUs: rows.rangeOutUs
        onMarkerActivated: timeUs => rows.timeline.navigation.jumpToPoint(timeUs)
    }
    Repeater {
        id: trackRows
        model: rows.dataModel.lanes
        Rectangle {
            id: lane
            required property int index
            required property var modelData
            property alias header: trackHeader
            width: rows.timeline.contentWidth
            height: rows.timeline.laneGeometry.heightFor(modelData.id)
            readonly property int visualRow: rows.visualLanes.findIndex(row => row.id === modelData.id
                && row.kind === modelData.kind)
            readonly property real visualY: rows.visualLanes[visualRow]?.top ?? y
            readonly property bool selected: Boolean(modelData.id) && rows.selection.selectedTrack?.id === modelData.id
            readonly property bool groupStart: visualRow > 0 && rows.visualLanes[visualRow - 1]?.kind !== modelData.kind
            readonly property var clips: rows.dataModel.clipsByTrack[modelData.id] || []
            objectName: "timelineLane-" + modelData.id
            opacity: visualRow < 0 ? 0 : 1
            color: selected ? Qt.tint(rows.theme.panel, Qt.rgba(rows.theme.accent.r, rows.theme.accent.g, rows.theme.accent.b, 0.18))
                : visualRow % 2 ? rows.theme.panel : Qt.darker(rows.theme.surface, 1.12)
            border.color: selected ? rows.theme.accent : rows.theme.line
            transform: Translate { y: lane.visualY - lane.y }
            Rectangle {
                width: parent.width
                height: 2
                visible: lane.groupStart && !lane.selected
                color: rows.theme.bg
            }
            TimelineTrackHeader {
                id: trackHeader
                x: rows.timeline.contentX
                width: rows.timeline.gutterWidth
                height: lane.height
                z: 2
                theme: rows.theme
                store: rows.store
                trackId: lane.modelData.id
                kind: lane.modelData.kind
                clipCount: lane.clips.length
                selected: lane.selected
                locked: Boolean(lane.modelData.locked)
                symbolFont: rows.symbolFont
                outputEnabled: lane.modelData.outputEnabled !== false
                trackName: rows.visualLanes[lane.visualRow]?.label || lane.modelData.label || (lane.modelData.kind === "video"
                    ? qsTrId("editor.timeline.video") : lane.modelData.kind === "audio"
                    ? qsTrId("editor.timeline.audio") : qsTrId("editor.timeline.subtitles"))
                dropTarget: Boolean(trackId) && rows.timeline.dropGesture.trackId === trackId
                onSelectedByUser: {
                    rows.selection.selectTrack(trackId)
                    rows.focusRequested()
                }
                onRenameStarted: rows.renameStarted(trackHeader)
                onContextRequested: scenePosition => rows.contextMenus.openTrack(trackHeader, scenePosition)
                TimelineTrackResize {
                    objectName: "trackResize-" + trackHeader.trackId
                    enabled: Boolean(trackHeader.trackId) && !trackHeader.editing
                    accent: rows.theme.accent
                    onResizeTo: height => rows.timeline.laneGeometry.resize(trackHeader.trackId, height)
                    onReleased: rows.timeline.returnToBounds()
                }
            }
            Repeater {
                model: lane.clips
                TimelineClip {
                    required property var modelData
                    clipData: modelData
                    assetName: rows.dataModel.clipName(modelData)
                    timelineMedia: rows.timelineMedia
                    sourceDurationUs: rows.dataModel.sourceDuration(modelData)
                    viewportStartUs: rows.timeline.viewportStartUs
                    viewportEndUs: rows.timeline.viewportEndUs
                    inViewport: lane.visualY < rows.timeline.contentY + rows.timeline.height
                        && lane.visualY + lane.height > rows.timeline.contentY
                    opacity: rows.movePreview.hides(modelData) ? 0 : lane?.modelData.outputEnabled === false ? 0.42 : 1
                    kind: lane.modelData.kind
                    theme: rows.theme
                    store: rows.store
                    compact: rows.compact
                    selected: Boolean(lane?.selected || rows.selection.selectedById[modelData.id])
                    selectionIds: rows.selection.clipIds
                    snapEdge: rows.interaction.snapTime
                    editEdge: rows.interaction.editEdge
                    offsetUs: rows.interaction.trimClipIds.includes(modelData.id) ? rows.interaction.editOffsetUs : 0
                    pointerRegion: rows.timeline.contentItem
                    pointerBoundaryX: rows.timeline.contentX + rows.timeline.gutterWidth
                    gutterWidth: rows.timeline.gutterWidth
                    pixelsPerSecond: rows.timeline.pixelsPerSecond
                    height: lane.height - 6
                    onSelectedByUser: (additive, preserve) => {
                        rows.selection.select(modelData.id, additive, preserve)
                        rows.focusRequested()
                    }
                    onContextRequested: scenePosition => rows.contextMenus.openClip(scenePosition)
                    onDraftChanged: (edge, deltaUs, contentPosition, movedVertically, clipIds) =>
                        rows.interaction.updateClip(modelData, kind, edge, deltaUs, contentPosition, movedVertically, clipIds)
                    onDraftFinished: rows.interaction.finishClip()
                    onEditCommitted: (edge, deltaUs, contentPosition, movedVertically) =>
                        rows.interaction.commitClip(modelData, kind, edge, deltaUs, contentPosition, movedVertically)
                }
            }
        }
    }
}
