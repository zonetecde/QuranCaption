pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: menus

    required property var store
    required property var lanes
    required property bool clipSelected
    required property string clipLinkAction
    required property int clipCount
    required property var linkSequence
    required property var deleteSequence
    required property var backspaceSequence
    required property string linkShortcutText
    required property string deleteShortcutText

    readonly property bool clipOpened: clipMenu.visible
    readonly property bool opened: trackMenu.visible || clipOpened
    readonly property int trackRow: lanes.findIndex(lane => lane.id === trackHeader?.trackId)
    readonly property string trackKind: lanes[trackRow]?.kind || ""
    property TimelineTrackHeader trackHeader

    signal deleteClipRequested()
    signal toggleClipLinkRequested()

    /**
     * Opens the menu for the requested lane heading.
     * @param {Item} header The track heading receiving the context request.
     * @param {point} position The menu position in timeline coordinates.
     */
    function openTrack(header, position) {
        trackHeader = header
        trackMenu.x = position.x
        trackMenu.y = position.y
        trackMenu.open()
    }

    /**
     * Opens the menu for the current selection.
     * @param {point} position The menu position in timeline coordinates.
     */
    function openClip(position) {
        clipMenu.x = position.x
        clipMenu.y = position.y
        clipMenu.open()
    }

    /** Closes the selection menu before a shortcut modifies the selection. */
    function closeClip() {
        if (clipOpened)
            clipMenu.close()
    }

    component MenuCommand: MenuItem {
        id: command
        required property string shortcutText
        Accessible.description: shortcutText

        contentItem: RowLayout {
            spacing: 16
            Label {
                Layout.fillWidth: true
                text: command.text
                font: command.font
                elide: Text.ElideRight
                color: command.highlighted ? command.palette.highlightedText : command.palette.text
            }
            Label {
                objectName: command.objectName + "-shortcut"
                text: command.shortcutText
                font: command.font
                horizontalAlignment: Text.AlignRight
                color: command.highlighted ? command.palette.highlightedText : command.palette.placeholderText
            }
        }
    }

    Menu {
        id: trackMenu
        popupType: Popup.Item
        implicitWidth: 248

        Shortcut {
            id: renameKey
            sequence: "F2"
            enabled: trackMenu.visible && renameItem.enabled
            autoRepeat: false
            onActivated: renameItem.click()
        }
        Shortcut {
            id: upKey
            sequence: "Ctrl+Up"
            enabled: trackMenu.visible && upItem.enabled
            autoRepeat: false
            onActivated: upItem.click()
        }
        Shortcut {
            id: downKey
            sequence: "Ctrl+Down"
            enabled: trackMenu.visible && downItem.enabled
            autoRepeat: false
            onActivated: downItem.click()
        }
        Shortcut {
            id: trackDeleteKey
            sequence: "Delete"
            enabled: trackMenu.visible && deleteTrackItem.enabled
            autoRepeat: false
            onActivated: deleteTrackItem.click()
        }

        MenuCommand {
            id: renameItem
            objectName: "renameTrackMenuItem"
            text: qsTrId("editor.timeline.renameTrack")
            shortcutText: renameKey.nativeText
            enabled: menus.trackRow >= 0
            onTriggered: menus.trackHeader?.beginRename()
        }
        MenuCommand {
            id: upItem
            objectName: "moveTrackUpMenuItem"
            text: qsTrId("editor.timeline.moveTrackUp")
            shortcutText: upKey.nativeText
            enabled: menus.trackRow > 0 && menus.lanes[menus.trackRow - 1]?.kind === menus.trackKind
            onTriggered: menus.store.moveTrack(menus.trackHeader.trackId, -1)
        }
        MenuCommand {
            id: downItem
            objectName: "moveTrackDownMenuItem"
            text: qsTrId("editor.timeline.moveTrackDown")
            shortcutText: downKey.nativeText
            enabled: menus.trackRow >= 0 && menus.lanes[menus.trackRow + 1]?.kind === menus.trackKind
            onTriggered: menus.store.moveTrack(menus.trackHeader.trackId, 1)
        }
        MenuCommand {
            id: deleteTrackItem
            objectName: "deleteTrackMenuItem"
            text: qsTrId("editor.timeline.deleteTrack")
            shortcutText: trackDeleteKey.nativeText
            enabled: menus.trackRow >= 0
            onTriggered: menus.store.removeTrack(menus.trackHeader.trackId)
        }
    }

    Menu {
        id: clipMenu
        popupType: Popup.Item
        implicitWidth: 248

        Shortcut {
            sequence: menus.linkSequence
            enabled: clipMenu.visible && Boolean(menus.clipLinkAction)
            autoRepeat: false
            onActivated: menus.toggleClipLinkRequested()
        }
        Shortcut {
            sequences: [menus.deleteSequence, menus.backspaceSequence]
            enabled: clipMenu.visible && menus.clipSelected
            autoRepeat: false
            onActivated: menus.deleteClipRequested()
        }

        MenuCommand {
            objectName: menus.clipLinkAction === "unlink" ? "unlinkClipMenuItem" : "linkClipMenuItem"
            text: menus.clipLinkAction === "unlink" ? qsTrId("editor.timeline.unlink") : qsTrId("editor.timeline.link")
            shortcutText: menus.linkShortcutText
            visible: Boolean(menus.clipLinkAction)
            onTriggered: menus.toggleClipLinkRequested()
        }
        MenuCommand {
            objectName: "deleteClipMenuItem"
            text: menus.clipCount > 1 ? qsTrId("editor.timeline.deleteSelectedClips") : qsTrId("editor.timeline.deleteClip")
            shortcutText: menus.deleteShortcutText
            enabled: menus.clipSelected
            onTriggered: menus.deleteClipRequested()
        }
    }
}
