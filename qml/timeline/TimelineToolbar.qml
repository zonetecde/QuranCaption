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
    property bool phonePortrait: false
    property bool phoneCaptions: false
    property bool showCaptionVideo: false
    property bool snapEnabled
    property real rangeInUs: -1
    property real rangeOutUs: -1
    readonly property bool popupOpen: tracksMenu.visible || navigation.popupOpen
    Layout.fillWidth: true
    spacing: 0

    component TimelineTool: AppToolButton {
        Layout.minimumWidth: toolbar.phonePortrait ? 44 : 0
        Layout.preferredHeight: toolbar.phonePortrait ? 48 : implicitHeight
        topInset: toolbar.phonePortrait ? 7 : 0
        bottomInset: topInset
    }

    EditorPanelHeading {
        visible: !toolbar.phonePortrait
        theme: toolbar.timelineTheme
        text: qsTrId("editor.timeline.title")
    }
    Item { visible: toolbar.phonePortrait; Layout.fillWidth: true }
    TimelineTool {
        objectName: "timelineSnapButton"
        text: qsTrId("editor.timeline.snap")
        checkable: true
        checked: toolbar.snapEnabled
        onToggled: toolbar.snapEnabled = checked
    }
    TimelineTool {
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
                symbol: "movie"
                text: qsTrId("editor.timeline.addVideoTrack")
                onTriggered: {
                    if (toolbar.phoneCaptions)
                        toolbar.showCaptionVideo = true
                    toolbar.viewport.navigation.addTrack("video")
                }
            }
            EditorMenu.Command {
                objectName: "addAudioTrackMenuItem"
                symbol: "music_note"
                text: qsTrId("editor.timeline.addAudioTrack")
                onTriggered: toolbar.viewport.navigation.addTrack("audio")
            }
            EditorMenu.Command {
                objectName: "addSubtitleTrackMenuItem"
                symbol: "subtitles"
                text: qsTrId("editor.timeline.addSubtitleTrack")
                onTriggered: toolbar.viewport.navigation.addTrack("subtitle")
            }
            Instantiator {
                model: toolbar.phoneCaptions ? 1 : 0
                delegate: EditorMenu.Command {
                    objectName: "toggleCaptionVideoTracks"
                    symbol: toolbar.showCaptionVideo ? "visibility_off" : "visibility"
                    text: toolbar.showCaptionVideo ? qsTrId("editor.timeline.hideVideoLanes")
                        : qsTrId("editor.timeline.showVideoLanes")
                    onTriggered: toolbar.showCaptionVideo = !toolbar.showCaptionVideo
                }
                onObjectAdded: (index, item) => tracksMenu.addItem(item)
                onObjectRemoved: (index, item) => tracksMenu.removeItem(item)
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
        Layout.minimumWidth: toolbar.phonePortrait ? 44 : 0
        Layout.preferredHeight: toolbar.phonePortrait ? 48 : implicitHeight
        topInset: toolbar.phonePortrait ? 7 : 0
        bottomInset: topInset
        shortcutsEnabled: toolbar.navigationShortcutsEnabled
        onSeekRequested: timeUs => toolbar.viewport.navigation.jumpToPoint(timeUs)
        durationUs: toolbar.preview.durationUs
        rangeMarked: toolbar.rangeInUs >= 0 || toolbar.rangeOutUs >= 0
        onRangeMarkRequested: fromStart => toolbar.markRange(fromStart)
        onRangeClearRequested: toolbar.clearRange()
    }
    TimelineTool {
        objectName: "timelineZoomOutButton"
        text: toolbar.symbolFont ? "zoom_out" : "−"
        font.family: toolbar.symbolFont || Qt.application.font.family
        font.pixelSize: 18
        Accessible.name: qsTrId("editor.timeline.zoomOut")
        ToolTip.visible: hovered || visualFocus
        ToolTip.text: Accessible.name
        enabled: toolbar.viewport.zoomLevel > 0.25
        onClicked: toolbar.viewport.navigation.zoomTimeline(0.8, toolbar.viewport.navigation.zoomAnchor())
    }
    TimelineTool {
        objectName: "timelineZoomInButton"
        text: toolbar.symbolFont ? "zoom_in" : "+"
        font.family: toolbar.symbolFont || Qt.application.font.family
        font.pixelSize: 18
        Accessible.name: qsTrId("editor.timeline.zoomIn")
        ToolTip.visible: hovered || visualFocus
        ToolTip.text: Accessible.name
        enabled: toolbar.viewport.zoomLevel < 16
        onClicked: toolbar.viewport.navigation.zoomTimeline(1.25, toolbar.viewport.navigation.zoomAnchor())
    }
    Label {
        Layout.rightMargin: toolbar.phonePortrait ? 4 : 12
        font.pixelSize: toolbar.phonePortrait ? 11 : Qt.application.font.pixelSize
        text: toolbar.dataModel.timeLabel(toolbar.preview.positionUs, true)
        color: toolbar.timelineTheme.text
        font.family: toolbar.timelineTheme.monoFamily
    }
    /** @param {boolean} fromStart Whether to mark the start of the active range at the playhead. */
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
