pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "gestures"

Flickable {
    id: group
    required property var timeline
    required property bool audio
    readonly property int bottomPadding: 10
    readonly property real topInTimeline: timeline.rulerHeight + y
    readonly property var tracks: timeline.dataModel.lanes.filter(lane => (lane.kind === "audio") === audio)
    readonly property var lanes: timeline.laneGeometry.lanes.filter(lane => (lane.kind === "audio") === audio)
    readonly property var visualLanes: timeline.visualLanes.filter(lane => (lane.kind === "audio") === audio)
    readonly property real committedHeight: (lanes[lanes.length - 1]?.bottom ?? 0) + bottomPadding
    readonly property var selectedTrackHeader: rows.selectedTrackHeader

    clip: true
    flickableDirection: Flickable.VerticalFlick
    boundsBehavior: Flickable.StopAtBounds
    contentWidth: width
    contentHeight: Math.max(committedHeight, (visualLanes[visualLanes.length - 1]?.bottom ?? 0) + bottomPadding)
    ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

    TimelineScrubber {
        x: -group.timeline.contentX
        height: Math.max(group.contentHeight, group.height)
        timeline: group.timeline
        preview: group.timeline.preview
        selection: group.timeline.selection
        rulerHeight: 0
    }

    TimelineRows {
        id: rows
        x: -group.timeline.contentX
        group: group
        timeline: group.timeline
        store: group.timeline.store
        theme: group.timeline.theme
        compact: group.timeline.compact
        symbolFont: group.timeline.symbolFont
        timelineMedia: group.timeline.timelineMedia
        visualLanes: group.visualLanes
        dataModel: group.timeline.dataModel
        selection: group.timeline.selection
        interaction: group.timeline.interaction
        movePreview: movingClips
        contextMenus: group.timeline.contextMenus
        onRenameStarted: header => group.timeline.renameStarted(header)
        onFocusRequested: group.timeline.focusRequested()
    }

    Label {
        visible: !group.audio && group.timeline.dataModel.clips.length === 0 && !group.timeline.dropGesture.placement
        x: group.timeline.gutterWidth
        y: group.contentY
        width: Math.max(0, group.width - x)
        height: group.height
        text: qsTrId("editor.timeline.empty")
        color: group.timeline.theme.muted
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
        elide: Text.ElideRight
    }

    TimelineMovePreview {
        id: movingClips
        width: group.width
        height: group.contentHeight
        z: 1
        viewport: group.timeline
        gesture: group.timeline.dropGesture
        dataModel: group.timeline.dataModel
        theme: group.timeline.theme
        visualLanes: group.visualLanes
        media: group.timeline.timelineMedia
        gutterWidth: group.timeline.gutterWidth
        pixelsPerSecond: group.timeline.pixelsPerSecond
    }
}
