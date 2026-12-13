pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"
import "TimelineGeometry.js" as TimelineGeometry
import "navigation"

AppToolButton {
    id: navigation
    objectName: "timelineNavigationButton"
    required property var store
    required property AppTheme theme
    required property var markers
    required property var clips
    required property real positionUs
    required property var formatTime
    required property real durationUs
    required property bool rangeMarked
    property string symbolFont
    property bool shortcutsEnabled: true
    readonly property bool popupOpen: menu.visible || editor.visible
    readonly property bool supported: typeof store.saveMarker === "function"
    readonly property var sortedMarkers: Array.from(markers).sort((a, b) => a.timeUs - b.timeUs)

    signal seekRequested(real timeUs)
    signal rangeMarkRequested(bool fromStart)
    signal rangeClearRequested()
    visible: supported
    text: symbolFont ? "bookmark" : "◆"
    font.family: symbolFont
    font.pixelSize: 17
    Accessible.name: qsTrId("editor.timeline.navigation")
    ToolTip.visible: hovered
    ToolTip.text: Accessible.name
    onClicked: menu.open()

    /** Finds the nearest marker or clip edge, or returns -1 when absent. */
    function neighboringPoint(forward) {
        return TimelineGeometry.neighboringPoint(markers, clips, positionUs, forward)
    }

    /** Moves to the nearest point in the requested direction, when present. */
    function jump(forward) {
        const point = neighboringPoint(forward)
        if (point >= 0)
            seekRequested(point)
    }

    /** Opens the marker list and prepares the name field for the playhead position. */
    function openMarkers() {
        editor.openAt(positionUs)
    }

    Shortcut {
        id: markerShortcut
        sequence: "M"
        enabled: navigation.supported && navigation.shortcutsEnabled && !navigation.popupOpen
        autoRepeat: false
        onActivated: navigation.openMarkers()
    }
    Shortcut {
        id: previousShortcut
        sequence: "Alt+Left"
        enabled: markerShortcut.enabled
        onActivated: navigation.jump(false)
    }
    Shortcut {
        id: nextShortcut
        sequence: "Alt+Right"
        enabled: markerShortcut.enabled
        onActivated: navigation.jump(true)
    }
    Shortcut {
        id: inShortcut
        sequence: "I"
        enabled: markerShortcut.enabled && navigation.durationUs > 0
        autoRepeat: false
        onActivated: navigation.rangeMarkRequested(true)
    }
    Shortcut {
        id: outShortcut
        sequence: "O"
        enabled: inShortcut.enabled
        autoRepeat: false
        onActivated: navigation.rangeMarkRequested(false)
    }
    Shortcut {
        id: clearRangeShortcut
        sequence: "Ctrl+Shift+X"
        enabled: markerShortcut.enabled && navigation.rangeMarked
        autoRepeat: false
        onActivated: navigation.rangeClearRequested()
    }

    EditorMenu {
        id: menu
        width: Math.min((navigation.Window.width || 320) - 12, 304)
        y: navigation.height
        theme: navigation.theme
        readonly property real previousPoint: visible ? navigation.neighboringPoint(false) : -1
        readonly property real nextPoint: visible ? navigation.neighboringPoint(true) : -1

        EditorMenu.Command {
            symbol: "bookmark"
            text: qsTrId("editor.timeline.markers")
            shortcutText: markerShortcut.nativeText
            onTriggered: navigation.openMarkers()
        }
        EditorMenu.Command {
            symbol: "skip_previous"
            text: qsTrId("editor.timeline.previousPoint")
            shortcutText: previousShortcut.nativeText
            enabled: menu.previousPoint >= 0
            onTriggered: navigation.jump(false)
        }
        EditorMenu.Command {
            symbol: "skip_next"
            text: qsTrId("editor.timeline.nextPoint")
            shortcutText: nextShortcut.nativeText
            enabled: menu.nextPoint >= 0
            onTriggered: navigation.jump(true)
        }
        MenuSeparator { }
        EditorMenu.Command {
            symbol: "first_page"
            text: qsTrId("editor.timeline.markIn")
            shortcutText: inShortcut.nativeText
            enabled: navigation.durationUs > 0
            onTriggered: navigation.rangeMarkRequested(true)
        }
        EditorMenu.Command {
            symbol: "last_page"
            text: qsTrId("editor.timeline.markOut")
            shortcutText: outShortcut.nativeText
            enabled: navigation.durationUs > 0
            onTriggered: navigation.rangeMarkRequested(false)
        }
        EditorMenu.Command {
            symbol: "clear"
            text: qsTrId("editor.timeline.clearRange")
            shortcutText: clearRangeShortcut.nativeText
            enabled: navigation.rangeMarked
            onTriggered: navigation.rangeClearRequested()
        }
    }
    MarkerEditorDialog {
        id: editor
        store: navigation.store
        theme: navigation.theme
        markers: navigation.sortedMarkers
        formatTime: navigation.formatTime
        mobile: menu.mobile
        onSeekRequested: timeUs => navigation.seekRequested(timeUs)
    }
}
