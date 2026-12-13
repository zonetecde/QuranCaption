pragma ComponentBehavior: Bound

import QtQuick
import "../components"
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
    property string quranFont
    required property var timelineMedia
    required property real nextSubtitleStartUs
    required property real rangeInUs
    required property real rangeOutUs
    required property TimelineData dataModel
    required property TimelineSelection selection
    required property TimelineInteraction interaction
    required property TimelineContextMenus contextMenus
    property real zoomLevel: 1
    property bool phonePortrait: false
    property bool hideVideoTracks: false
    onHideVideoTracksChanged: {
        if (hideVideoTracks) {
            const videoIds = new Set(dataModel.lanes.filter(lane => lane.kind === "video").map(lane => lane.id))
            if (videoIds.has(selection.trackId) || selection.clipIds.some(id => videoIds.has(dataModel.clipsById[id]?.trackId)))
                selection.clear()
        }
    }
    readonly property var displayedLanes: hideVideoTracks
        ? dataModel.lanes.filter(lane => lane.kind !== "video") : dataModel.lanes
    readonly property var visualLanes: laneGeometry.visualLanes
    readonly property int rulerHeight: ruler.height
    readonly property string projectId: dataModel.project.id || ""
    property string starterProjectId
    readonly property bool fitStarterTracks: Boolean(starterProjectId)
    onProjectIdChanged: starterProjectId = dataModel.project.revision === 0 ? projectId : ""
    readonly property real starterHeight: fitStarterTracks ? rulerHeight + trackGroups.starterHeight + timeScroll.height : 0
    signal renameStarted(TimelineTrackHeader header)
    signal focusRequested()
    objectName: "timelineScroll"
    readonly property int gutterWidth: phonePortrait ? 48 : compact ? 118 : 180
    readonly property int trackHeight: fitStarterTracks ? (compact ? 60 : 75) : (compact ? 44 : 52)
    readonly property real pixelsPerSecond: Math.max(30, (width - gutterWidth) / 20) * timeline.zoomLevel
    readonly property real durationSeconds: Math.max(20,
        Math.max(preview.durationUs, dataModel.lastMarkerUs) / 1000000 + 10)
    Layout.fillWidth: true
    Layout.fillHeight: true
    clip: true
    flickableDirection: Flickable.HorizontalFlick
    boundsBehavior: Flickable.StopAtBounds
    contentWidth: gutterWidth + durationSeconds * pixelsPerSecond
    contentHeight: height
    readonly property real viewportStartUs: timeAt(contentX + gutterWidth)
    readonly property real viewportEndUs: timeAt(contentX + width)
    ScrollBar.horizontal: AppScrollBar { id: timeScroll; policy: ScrollBar.AlwaysOn }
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
    readonly property var groupFor: trackGroups.groupFor
    readonly property var groupAt: trackGroups.groupAt
    /** @returns {?TimelineTrackHeader} The current delegate for the selected track. */
    function selectedTrackHeader() { return groupFor(selection.selectedTrack?.kind).selectedTrackHeader() }
    readonly property TimelineDropGesture dropGesture: TimelineDropGesture {
        viewport: timeline
        store: timeline.store
    }
    readonly property TimelineViewportNavigation navigation: TimelineViewportNavigation {
        timeline: timeline
        preview: timeline.preview
        interaction: timeline.interaction
    }
    readonly property TimelineLaneGeometry laneGeometry: TimelineLaneGeometry {
        projectId: timeline.projectId
        defaultHeight: timeline.trackHeight
        pictureAvailable: trackGroups.pictureAvailable
        audioAvailable: trackGroups.audioAvailable
        autoSplit: trackGroups.audioShare < 0
        committedLanes: timeline.displayedLanes
        previewLanes: {
            const layout = timeline.dropGesture.trackLayout
            if (!timeline.dropGesture.draft && timeline.dataModel.draftNeedsLane)
                return [{ id: timeline.dataModel.draftTrackId, kind: "subtitle", label: qsTrId("editor.timeline.subtitles") }]
                    .concat(committedLanes.filter(lane => lane.kind !== "subtitle" || lane.id))
            if (!layout)
                return committedLanes
            const lanes = timeline.dataModel.makeLanes(layout.tracks, layout.trackNames)
            return timeline.hideVideoTracks ? lanes.filter(lane => lane.kind !== "video") : lanes
        }
    }
    TimelineScrubber {
        timeline: timeline
        selection: timeline.selection
        height: ruler.height
        rulerHeight: ruler.height
    }
    TimelineRuler {
        id: ruler
        width: timeline.contentWidth
        theme: timeline.theme
        compact: timeline.compact
        scrollX: timeline.contentX
        viewportWidth: timeline.width
        viewportHeight: timeline.height - timeScroll.height
        gutterWidth: timeline.gutterWidth
        pixelsPerSecond: timeline.pixelsPerSecond
        markers: timeline.dataModel.markers
        formatTime: timeline.dataModel.timeLabel
        nextSubtitleStartUs: timeline.nextSubtitleStartUs
        rangeInUs: timeline.rangeInUs
        rangeOutUs: timeline.rangeOutUs
        onMarkerActivated: timeUs => timeline.navigation.jumpToPoint(timeUs)
    }
    TimelineTrackGroups {
        id: trackGroups
        timeline: timeline
        x: timeline.contentX
        y: ruler.height
        width: timeline.width
        height: Math.max(0, timeline.height - y - timeScroll.height)
    }
    Rectangle {
        z: 2
        objectName: "timelinePlayhead"
        readonly property real positionX: timeline.gutterWidth
            + TimelineGeometry.timeToPixels(timeline.preview.positionUs, timeline.pixelsPerSecond)
        visible: positionX >= timeline.contentX + timeline.gutterWidth
        x: positionX
        width: 2
        height: timeline.height
        color: timeline.theme.playhead
        Item {
            anchors.horizontalCenter: parent.horizontalCenter
            width: 14
            height: 7
            clip: true
            Rectangle {
                anchors.horizontalCenter: parent.horizontalCenter
                y: -5
                width: 10
                height: 10
                rotation: 45
                color: timeline.theme.playhead
            }
        }
    }
}
