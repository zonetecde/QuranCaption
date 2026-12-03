pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ToolButton {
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

    /**
     * Finds the closest marker or clip edge in the requested direction.
     * @param {boolean} forward Whether to look after the playhead.
     * @returns {number} Project time in microseconds, or -1 at the end of the sequence.
     */
    function neighboringPoint(forward) {
        const time = Math.round(positionUs)
        const candidates = markers.map(marker => marker.timeUs)
        for (const clip of clips)
            candidates.push(clip.inUs, clip.outUs)
        return candidates.reduce((nearest, point) => {
            if (forward ? point <= time : point >= time)
                return nearest
            if (nearest < 0 || (forward ? point < nearest : point > nearest))
                return point
            return nearest
        }, -1)
    }

    /**
     * Moves to the nearest navigation point when one exists.
     * @param {boolean} forward Whether to move after the playhead.
     */
    function jump(forward) {
        const point = neighboringPoint(forward)
        if (point >= 0)
            seekRequested(point)
    }

    /** Opens the marker list and prepares the name field for the playhead position. */
    function openMarkers() {
        const time = Math.round(positionUs)
        const current = markers.find(marker => marker.timeUs === time)
        editor.setDraft(current?.id || "", time, current?.name || "")
        editor.open()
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
        y: navigation.height
        theme: navigation.theme
        readonly property real previousPoint: visible ? navigation.neighboringPoint(false) : -1
        readonly property real nextPoint: visible ? navigation.neighboringPoint(true) : -1

        EditorMenu.Command {
            text: qsTrId("editor.timeline.markers")
            shortcutText: markerShortcut.nativeText
            onTriggered: navigation.openMarkers()
        }
        EditorMenu.Command {
            text: qsTrId("editor.timeline.previousPoint")
            shortcutText: previousShortcut.nativeText
            enabled: menu.previousPoint >= 0
            onTriggered: navigation.jump(false)
        }
        EditorMenu.Command {
            text: qsTrId("editor.timeline.nextPoint")
            shortcutText: nextShortcut.nativeText
            enabled: menu.nextPoint >= 0
            onTriggered: navigation.jump(true)
        }
        MenuSeparator { }
        EditorMenu.Command {
            text: qsTrId("editor.timeline.markIn")
            shortcutText: inShortcut.nativeText
            enabled: navigation.durationUs > 0
            onTriggered: navigation.rangeMarkRequested(true)
        }
        EditorMenu.Command {
            text: qsTrId("editor.timeline.markOut")
            shortcutText: outShortcut.nativeText
            enabled: navigation.durationUs > 0
            onTriggered: navigation.rangeMarkRequested(false)
        }
        EditorMenu.Command {
            text: qsTrId("editor.timeline.clearRange")
            shortcutText: clearRangeShortcut.nativeText
            enabled: navigation.rangeMarked
            onTriggered: navigation.rangeClearRequested()
        }
    }

    Dialog {
        id: editor
        parent: Overlay.overlay
        anchors.centerIn: parent
        modal: true
        width: Math.min(390, parent.width - 24)
        title: qsTrId("editor.timeline.markers")

        property string markerId
        property real timeUs
        property bool editFailed: false

        onOpened: {
            nameField.forceActiveFocus()
            nameField.selectAll()
        }

        /**
         * Opens an existing marker or starts a draft for an unmarked time.
         * @param {string} id Existing marker ID, or an empty string.
         * @param {number} time Project time in microseconds.
         * @param {string} name Existing label, or an empty string.
         */
        function setDraft(id, time, name) {
            markerId = id
            timeUs = time
            nameField.text = name
            editFailed = false
        }

        /** Saves the draft and keeps the editor open if persistence fails. */
        function save() {
            if (!saveButton.enabled)
                return
            if (navigation.store.saveMarker(markerId, timeUs, nameField.text))
                close()
            else
                editFailed = true
        }

        contentItem: ColumnLayout {
            spacing: 8

            ListView {
                id: markerList
                readonly property int rowHeight: menu.mobile ? 46 : 34
                visible: count > 0
                Layout.fillWidth: true
                Layout.preferredHeight: Math.min(count * rowHeight, 160)
                clip: true
                model: navigation.sortedMarkers
                ScrollBar.vertical: ScrollBar { }

                delegate: ItemDelegate {
                    id: markerRow
                    required property var modelData
                    width: markerList.width
                    height: markerList.rowHeight
                    text: navigation.formatTime(modelData.timeUs, true) + "  " + modelData.name
                    highlighted: modelData.id === editor.markerId
                    onClicked: {
                        navigation.seekRequested(modelData.timeUs)
                        editor.setDraft(modelData.id, modelData.timeUs, modelData.name)
                    }
                }
            }

            Label {
                text: navigation.formatTime(editor.timeUs, true)
                color: navigation.theme.muted
                font.family: "monospace"
            }
            TextField {
                id: nameField
                objectName: "timelineMarkerName"
                Layout.fillWidth: true
                placeholderText: qsTrId("editor.timeline.markerName")
                Accessible.name: placeholderText
                selectByMouse: true
                onAccepted: editor.save()
            }
            Label {
                visible: editor.editFailed
                text: navigation.store.errorMessage || ""
                color: navigation.theme.error
                Layout.fillWidth: true
                wrapMode: Text.Wrap
            }

            Flow {
                Layout.fillWidth: true
                spacing: 6
                Button {
                    objectName: "timelineMarkerRemove"
                    visible: Boolean(editor.markerId)
                    text: qsTrId("editor.timeline.removeMarker")
                    onClicked: {
                        if (navigation.store.removeMarker(editor.markerId))
                            editor.close()
                        else
                            editor.editFailed = true
                    }
                }
                Button {
                    text: qsTrId("common.cancel")
                    onClicked: editor.close()
                }
                Button {
                    id: saveButton
                    objectName: "timelineMarkerSave"
                    text: qsTrId("editor.timeline.saveMarker")
                    enabled: nameField.text.trim().length > 0
                    onClicked: editor.save()
                }
            }
        }
    }
}
