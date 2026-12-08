pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "TimelineGeometry.js" as TimelineGeometry
import "gestures"
import "navigation"

Flickable {
    id: timeline

    required property var store
    required property var preview
    required property var theme
    required property bool compact
    required property string symbolFont
    required property var timelineMedia
    required property real nextSubtitleStartUs
    required property real rangeInUs
    required property real rangeOutUs
    required property TimelineData dataModel
    required property TimelineSelection selection
    required property TimelineInteraction interaction
    required property TimelineContextMenus contextMenus
    property real zoomLevel: 1
    readonly property var visualLanes: laneGeometry.visualLanes
    readonly property var selectedTrackHeader: rows.selectedTrackHeader
    signal renameStarted(TimelineTrackHeader header)
    signal focusRequested()

    objectName: "timelineScroll"
    readonly property int gutterWidth: compact ? 118 : 184
    readonly property int trackHeight: compact ? 44 : 52
    readonly property real pixelsPerSecond: Math.max(30, (width - gutterWidth) / 20) * timeline.zoomLevel
    readonly property real durationSeconds: Math.max(20,
        Math.max(preview.durationUs, dataModel.lastMarkerUs) / 1000000 + 10)
    Layout.fillWidth: true
    Layout.fillHeight: true
    clip: true
    boundsBehavior: Flickable.StopAtBounds
    contentWidth: gutterWidth + durationSeconds * pixelsPerSecond
    contentHeight: laneGeometry.bottom + 10
    readonly property real viewportStartUs: timeAt(contentX + gutterWidth)
    readonly property real viewportEndUs: timeAt(contentX + width)
    ScrollBar.horizontal: ScrollBar { }
    ScrollBar.vertical: ScrollBar { }
    TimelinePinchHandler {
        timeline: timeline
    }
    TimelineZoomWheel {
        timeline: timeline
    }

    /**
     * Converts a horizontal content coordinate to project time.
     * @param {number} contentX Horizontal position including the gutter.
     * @returns {number} The nonnegative time in microseconds.
     */
    function timeAt(contentX) {
        return Math.max(0, Math.round(TimelineGeometry.pixelsToTime(contentX - gutterWidth, pixelsPerSecond)))
    }
    readonly property TimelineDropGesture dropGesture: TimelineDropGesture {
        viewport: timeline
        store: timeline.store
        lanes: timeline.laneGeometry.lanes
        rulerHeight: rows.rulerHeight
        trackHeight: timeline.trackHeight
        gutterWidth: timeline.gutterWidth
    }
    readonly property TimelineViewportNavigation navigation: TimelineViewportNavigation {
        timeline: timeline
        preview: timeline.preview
        interaction: timeline.interaction
    }
    readonly property TimelineLaneGeometry laneGeometry: TimelineLaneGeometry {
        projectId: timeline.dataModel.project.id || ""
        defaultHeight: timeline.trackHeight
        rulerHeight: rows.rulerHeight
        committedLanes: timeline.dataModel.lanes
        previewLanes: timeline.dropGesture.placement
            ? timeline.dataModel.makeLanes(timeline.dropGesture.placement.tracks, timeline.dropGesture.placement.trackNames)
            : committedLanes
    }
    TimelineScrubber {
        timeline: timeline
        preview: timeline.preview
        selection: timeline.selection
        rulerHeight: rows.rulerHeight
    }
    TimelineRows {
        id: rows
        timeline: timeline
        store: timeline.store
        theme: timeline.theme
        compact: timeline.compact
        symbolFont: timeline.symbolFont
        timelineMedia: timeline.timelineMedia
        visualLanes: timeline.visualLanes
        nextSubtitleStartUs: timeline.nextSubtitleStartUs
        rangeInUs: timeline.rangeInUs
        rangeOutUs: timeline.rangeOutUs
        dataModel: timeline.dataModel
        selection: timeline.selection
        interaction: timeline.interaction
        movePreview: movingClips
        contextMenus: timeline.contextMenus
        onRenameStarted: header => timeline.renameStarted(header)
        onFocusRequested: timeline.focusRequested()
    }
    Label {
        visible: timeline.dataModel.clips.length === 0 && !timeline.dropGesture.placement
        x: timeline.contentX + timeline.gutterWidth
        y: rows.rulerHeight
        width: Math.max(0, timeline.width - timeline.gutterWidth)
        height: Math.max(0, timeline.height - y)
        text: qsTrId("editor.timeline.empty")
        color: timeline.theme.muted
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
        elide: Text.ElideRight
    }
    TimelineMovePreview {
        id: movingClips
        x: timeline.contentX
        width: timeline.width
        height: timeline.contentHeight
        clip: true
        z: 1
        viewport: timeline
        gesture: timeline.dropGesture
        dataModel: timeline.dataModel
        theme: timeline.theme
        visualLanes: timeline.visualLanes
        media: timeline.timelineMedia
        gutterWidth: timeline.gutterWidth
        pixelsPerSecond: timeline.pixelsPerSecond
    }
    Rectangle {
        z: 2
        objectName: "timelinePlayhead"
        readonly property real positionX: timeline.gutterWidth
            + TimelineGeometry.timeToPixels(timeline.preview.positionUs, timeline.pixelsPerSecond)
        visible: positionX >= timeline.contentX + timeline.gutterWidth
        x: positionX
        width: 1
        height: Math.max(timeline.contentHeight, timeline.height)
        color: timeline.theme.playhead
    }
}
