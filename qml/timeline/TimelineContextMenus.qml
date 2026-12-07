pragma ComponentBehavior: Bound

import QtQuick
import "../components"

Item {
    id: menus

    required property AppTheme theme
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
    property bool clipCanSplit: false
    property var splitSequence: "Ctrl+K"
    property string splitShortcutText: "Ctrl+K"
    property bool clipCanDuplicate: false
    property var duplicateSequence: "Ctrl+D"
    property string duplicateShortcutText: "Ctrl+D"
    property bool clipboardShortcutsEnabled
    property bool clipCanCopy
    property bool clipCanPaste

    readonly property bool clipOpened: clipMenu.visible
    readonly property bool opened: trackMenu.visible || clipOpened
    readonly property int trackRow: lanes.findIndex(lane => lane.id === trackHeader?.trackId)
    readonly property string trackKind: lanes[trackRow]?.kind || ""
    readonly property bool trackOutputEnabled: lanes[trackRow]?.outputEnabled !== false
    readonly property bool trackLocked: Boolean(lanes[trackRow]?.locked)
    property TimelineTrackHeader trackHeader

    signal deleteClipRequested()
    signal splitClipRequested()
    signal duplicateClipRequested()
    signal copyClipRequested(bool cut)
    signal pasteClipRequested()
    signal toggleClipLinkRequested()

    /**
     * Opens the menu for the requested lane heading.
     * @param {Item} header The track heading receiving the context request.
     * @param {point} position The pointer position in window coordinates.
     */
    function openTrack(header, position) {
        trackHeader = header
        trackMenu.popup(menus, menus.mapFromItem(null, position.x, position.y))
    }

    /**
     * Opens the menu for the current selection.
     * @param {point} position The pointer position in window coordinates.
     */
    function openClip(position) {
        clipMenu.popup(menus, menus.mapFromItem(null, position.x, position.y))
    }

    /** Closes the selection menu before a shortcut modifies the selection. */
    function closeClip() {
        if (clipOpened)
            clipMenu.close()
    }

    Shortcut {
        sequence: copyShortcut.sequence
        enabled: menus.clipboardShortcutsEnabled && !menus.opened && copyItem.enabled
        autoRepeat: false
        onActivated: menus.copyClipRequested(false)
    }
    Shortcut {
        sequence: cutShortcut.sequence
        enabled: menus.clipboardShortcutsEnabled && !menus.opened && cutItem.enabled
        autoRepeat: false
        onActivated: menus.copyClipRequested(true)
    }
    Shortcut {
        sequence: pasteShortcut.sequence
        enabled: menus.clipboardShortcutsEnabled && !menus.opened && pasteItem.enabled
        autoRepeat: false
        onActivated: menus.pasteClipRequested()
    }

    EditorMenu {
        id: trackMenu
        theme: menus.theme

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

        EditorMenu.Command {
            id: renameItem
            objectName: "renameTrackMenuItem"
            text: qsTrId("editor.timeline.renameTrack")
            shortcutText: renameKey.nativeText
            enabled: menus.trackRow >= 0
            onTriggered: menus.trackHeader?.beginRename()
        }
        EditorMenu.Command {
            id: upItem
            objectName: "moveTrackUpMenuItem"
            text: qsTrId("editor.timeline.moveTrackUp")
            shortcutText: upKey.nativeText
            enabled: !menus.trackLocked && menus.trackRow > 0 && !menus.lanes[menus.trackRow - 1]?.locked
                && menus.lanes[menus.trackRow - 1]?.kind === menus.trackKind
            onTriggered: menus.store.moveTrack(menus.trackHeader.trackId, -1)
        }
        EditorMenu.Command {
            id: downItem
            objectName: "moveTrackDownMenuItem"
            text: qsTrId("editor.timeline.moveTrackDown")
            shortcutText: downKey.nativeText
            enabled: !menus.trackLocked && menus.trackRow >= 0 && !menus.lanes[menus.trackRow + 1]?.locked
                && menus.lanes[menus.trackRow + 1]?.kind === menus.trackKind
            onTriggered: menus.store.moveTrack(menus.trackHeader.trackId, 1)
        }
        EditorMenu.Command {
            objectName: "trackOutputMenuItem"
            text: menus.trackKind === "audio"
                ? (menus.trackOutputEnabled ? qsTrId("editor.timeline.muteTrack") : qsTrId("editor.timeline.unmuteTrack"))
                : (menus.trackOutputEnabled ? qsTrId("editor.timeline.hideTrack") : qsTrId("editor.timeline.showTrack"))
            enabled: menus.trackRow >= 0 && typeof menus.store.setTrackOutputEnabled === "function"
            onTriggered: menus.store.setTrackOutputEnabled(menus.trackHeader.trackId, !menus.trackOutputEnabled)
        }
        EditorMenu.Command {
            objectName: "trackLockMenuItem"
            text: menus.trackLocked ? qsTrId("editor.timeline.unlockTrack") : qsTrId("editor.timeline.lockTrack")
            enabled: menus.trackRow >= 0 && typeof menus.store.setTrackLocked === "function"
            onTriggered: menus.store.setTrackLocked(menus.trackHeader.trackId, !menus.trackLocked)
        }
        EditorMenu.Command {
            id: deleteTrackItem
            objectName: "deleteTrackMenuItem"
            text: qsTrId("editor.timeline.deleteTrack")
            shortcutText: trackDeleteKey.nativeText
            enabled: menus.trackRow >= 0 && !menus.trackLocked
            onTriggered: menus.store.removeTrack(menus.trackHeader.trackId)
        }
    }

    EditorMenu {
        id: clipMenu
        theme: menus.theme

        Shortcut {
            sequence: menus.linkSequence
            enabled: clipMenu.visible && linkItem.enabled
            autoRepeat: false
            onActivated: menus.toggleClipLinkRequested()
        }
        Shortcut {
            sequence: menus.splitSequence
            enabled: clipMenu.visible && menus.clipCanSplit
            autoRepeat: false
            onActivated: menus.splitClipRequested()
        }
        Shortcut {
            sequence: menus.duplicateSequence
            enabled: clipMenu.visible && menus.clipCanDuplicate
            autoRepeat: false
            onActivated: menus.duplicateClipRequested()
        }
        Shortcut {
            sequences: [menus.deleteSequence, menus.backspaceSequence]
            enabled: clipMenu.visible && menus.clipSelected
            autoRepeat: false
            onActivated: menus.deleteClipRequested()
        }
        Shortcut {
            id: copyShortcut
            sequence: StandardKey.Copy
            enabled: clipMenu.visible && copyItem.enabled
            autoRepeat: false
            onActivated: menus.copyClipRequested(false)
        }
        Shortcut {
            id: cutShortcut
            sequence: StandardKey.Cut
            enabled: clipMenu.visible && cutItem.enabled
            autoRepeat: false
            onActivated: menus.copyClipRequested(true)
        }
        Shortcut {
            id: pasteShortcut
            sequence: StandardKey.Paste
            enabled: clipMenu.visible && pasteItem.enabled
            autoRepeat: false
            onActivated: menus.pasteClipRequested()
        }

        EditorMenu.Command {
            id: linkItem
            objectName: menus.clipLinkAction === "link" ? "linkClipMenuItem" : "unlinkClipMenuItem"
            text: menus.clipLinkAction === "link" ? qsTrId("editor.timeline.link") : qsTrId("editor.timeline.unlink")
            shortcutText: menus.linkShortcutText
            enabled: Boolean(menus.clipLinkAction)
            onTriggered: menus.toggleClipLinkRequested()
        }
        EditorMenu.Command {
            objectName: "splitClipMenuItem"
            text: qsTrId("editor.timeline.splitClip")
            shortcutText: menus.splitShortcutText
            enabled: menus.clipCanSplit
            onTriggered: menus.splitClipRequested()
        }
        EditorMenu.Command {
            objectName: "duplicateClipMenuItem"
            text: qsTrId("editor.timeline.duplicateClip")
            shortcutText: menus.duplicateShortcutText
            enabled: menus.clipCanDuplicate
            onTriggered: menus.duplicateClipRequested()
        }
        EditorMenu.Command {
            id: copyItem
            objectName: "copyClipMenuItem"
            text: qsTrId("editor.timeline.copyClip")
            shortcutText: copyShortcut.nativeText
            enabled: menus.clipCanCopy
            onTriggered: menus.copyClipRequested(false)
        }
        EditorMenu.Command {
            id: cutItem
            objectName: "cutClipMenuItem"
            text: qsTrId("editor.timeline.cutClip")
            shortcutText: cutShortcut.nativeText
            enabled: menus.clipCanCopy && menus.clipSelected
            onTriggered: menus.copyClipRequested(true)
        }
        EditorMenu.Command {
            id: pasteItem
            objectName: "pasteClipMenuItem"
            text: qsTrId("editor.timeline.pasteClip")
            shortcutText: pasteShortcut.nativeText
            enabled: menus.clipCanPaste
            onTriggered: menus.pasteClipRequested()
        }
        EditorMenu.Command {
            objectName: "deleteClipMenuItem"
            text: menus.clipCount > 1 ? qsTrId("editor.timeline.deleteSelectedClips") : qsTrId("editor.timeline.deleteClip")
            shortcutText: menus.deleteShortcutText
            enabled: menus.clipSelected
            onTriggered: menus.deleteClipRequested()
        }
    }
}
