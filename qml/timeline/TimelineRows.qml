pragma ComponentBehavior: Bound

import QtQuick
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
        model: rows.dataModel.lanes
        Rectangle {
            id: lane
            required property int index
            required property var modelData
            width: rows.timeline.contentWidth
            height: rows.timeline.trackHeight
            readonly property int visualRow: rows.visualLanes.findIndex(row => row.id === modelData.id
                && row.kind === modelData.kind)
            readonly property real visualY: rows.rulerHeight + visualRow * rows.timeline.trackHeight
            opacity: visualRow < 0 ? 0 : 1
            color: visualRow % 2 ? rows.theme.bg : rows.theme.surface
            transform: Translate { y: lane.visualY - lane.y }

            TimelineTrackHeader {
                id: trackHeader
                x: rows.timeline.contentX
                width: rows.timeline.gutterWidth
                height: lane.height
                z: 2
                theme: rows.theme
                store: rows.store
                trackId: lane.modelData.id
                locked: Boolean(lane.modelData.locked)
                symbolFont: rows.symbolFont
                outputEnabled: lane.modelData.outputEnabled !== false
                trackName: rows.visualLanes[lane.visualRow]?.label || lane.modelData.label || (lane.modelData.kind === "video"
                    ? qsTrId("editor.timeline.video") : lane.modelData.kind === "audio"
                    ? qsTrId("editor.timeline.audio") : qsTrId("editor.timeline.subtitles"))
                dropTarget: Boolean(trackId) && rows.timeline.dropGesture.trackId === trackId
                onRenameStarted: rows.renameStarted(trackHeader)
                onContextRequested: scenePosition => rows.contextMenus.openTrack(trackHeader, scenePosition)
            }

            Repeater {
                model: rows.dataModel.clipsByTrack[lane.modelData.id] || []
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
                    opacity: rows.movePreview.hides(modelData) ? 0 : 1
                    kind: lane.modelData.kind
                    theme: rows.theme
                    store: rows.store
                    compact: rows.compact
                    selected: Boolean(rows.selection.selectedById[modelData.id])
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
