pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

RowLayout {
    id: toolbar
    required property AppTheme timelineTheme
    required property TimelineData dataModel
    required property var preview
    required property var store
    required property bool navigationShortcutsEnabled
    required property var viewport
    property string symbolFont
    property bool snapEnabled
    property real rangeInUs: -1
    property real rangeOutUs: -1
    readonly property bool popupOpen: tracksMenu.visible || navigation.popupOpen
    Layout.fillWidth: true
    spacing: 0

    EditorPanelHeading { theme: toolbar.timelineTheme; text: qsTrId("editor.timeline.title") }
    ToolButton {
        objectName: "timelineSnapButton"
        text: qsTrId("editor.timeline.snap")
        checkable: true
        checked: toolbar.snapEnabled
        onToggled: toolbar.snapEnabled = checked
    }
    ToolButton {
        id: tracksButton
        objectName: "timelineTracksButton"
        text: qsTrId("editor.timeline.tracks")
        onClicked: tracksMenu.visible ? tracksMenu.close() : tracksMenu.open()

        EditorMenu {
            id: tracksMenu
            y: tracksButton.height
            theme: toolbar.timelineTheme
            closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutsideParent

            EditorMenu.Command {
                objectName: "addVideoTrackMenuItem"
                text: qsTrId("editor.timeline.addVideoTrack")
                onTriggered: toolbar.viewport.navigation.addTrack("video")
            }
            EditorMenu.Command {
                objectName: "addAudioTrackMenuItem"
                text: qsTrId("editor.timeline.addAudioTrack")
                onTriggered: toolbar.viewport.navigation.addTrack("audio")
            }
            EditorMenu.Command {
                objectName: "addSubtitleTrackMenuItem"
                text: qsTrId("editor.timeline.addSubtitleTrack")
                onTriggered: toolbar.viewport.navigation.addTrack("subtitle")
            }
        }
    }
    TimelineNavigation {
        id: navigation
        store: toolbar.store
        theme: toolbar.timelineTheme
        markers: toolbar.dataModel.markers
        clips: toolbar.dataModel.clips
        positionUs: toolbar.preview.positionUs
        formatTime: toolbar.dataModel.timeLabel
        symbolFont: toolbar.symbolFont
        shortcutsEnabled: toolbar.navigationShortcutsEnabled
        onSeekRequested: timeUs => toolbar.viewport.navigation.jumpToPoint(timeUs)
        durationUs: toolbar.preview.durationUs
        rangeMarked: toolbar.rangeInUs >= 0 || toolbar.rangeOutUs >= 0
        onRangeMarkRequested: fromStart => toolbar.markRange(fromStart)
        onRangeClearRequested: toolbar.clearRange()
    }
    ToolButton {
        objectName: "timelineZoomOutButton"
        text: "−"
        Accessible.name: qsTrId("editor.timeline.zoomOut")
        enabled: toolbar.viewport.zoomLevel > 0.25
        onClicked: toolbar.viewport.navigation.zoomTimeline(0.8, toolbar.viewport.navigation.zoomAnchor())
    }
    ToolButton {
        objectName: "timelineZoomInButton"
        text: "+"
        Accessible.name: qsTrId("editor.timeline.zoomIn")
        enabled: toolbar.viewport.zoomLevel < 16
        onClicked: toolbar.viewport.navigation.zoomTimeline(1.25, toolbar.viewport.navigation.zoomAnchor())
    }
    Label {
        Layout.rightMargin: 12
        text: toolbar.dataModel.timeLabel(toolbar.preview.positionUs, true)
        color: toolbar.timelineTheme.text
        font.family: "monospace"
    }
    /**
     * Marks a sequence boundary at the playhead for this editing session.
     * @param {boolean} fromStart Whether to set the start boundary.
     */
    function markRange(fromStart) {
        const timeUs = Math.max(0, Math.min(preview.durationUs, Math.round(preview.positionUs)))
        if (fromStart) {
            rangeInUs = timeUs
            if (rangeOutUs <= timeUs)
                rangeOutUs = -1
        } else {
            rangeOutUs = timeUs
            if (rangeInUs >= timeUs)
                rangeInUs = -1
        }
    }

    /** Clears both temporary sequence marks. */
    function clearRange() {
        rangeInUs = -1
        rangeOutUs = -1
    }
}
