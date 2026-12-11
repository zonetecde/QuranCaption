pragma ComponentBehavior: Bound

import QtQuick
import "../components"

Item {
    id: menus

    required property AppTheme theme
    required property var store
    property var selectedClipIds: []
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
    required property bool selectedTrackShortcutsEnabled
    required property var selectedTrackHeader
    readonly property int copySequence: StandardKey.Copy
    readonly property int cutSequence: StandardKey.Cut
    readonly property int pasteSequence: StandardKey.Paste

    readonly property bool clipOpened: clipMenu.visible
    readonly property bool opened: trackMenu.visible || clipOpened
    readonly property int trackRow: trackMenu.trackRow
    readonly property string trackKind: trackMenu.trackKind
    readonly property bool trackOutputEnabled: trackMenu.trackOutputEnabled
    readonly property bool trackLocked: trackMenu.trackLocked
    property alias trackHeader: trackMenu.trackHeader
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
     * Opens the menu for the clip under the pointer.
     * @param {point} position The pointer position in window coordinates.
     * @param {string} clipId The clip receiving the context request.
     */
    function openClip(position, clipId) {
        clipMenu.contextClipId = clipId
        clipMenu.popup(menus, menus.mapFromItem(null, position.x, position.y))
    }

    /** Closes the selection menu before a shortcut modifies the selection. */
    function closeClip() {
        if (clipOpened)
            clipMenu.close()
    }

    Shortcut {
        sequence: menus.copySequence
        enabled: menus.clipboardShortcutsEnabled && !menus.opened && menus.clipCanCopy
        autoRepeat: false
        onActivated: menus.copyClipRequested(false)
    }
    Shortcut {
        sequence: menus.cutSequence
        enabled: menus.clipboardShortcutsEnabled && !menus.opened && menus.clipCanCopy && menus.clipSelected
        autoRepeat: false
        onActivated: menus.copyClipRequested(true)
    }
    Shortcut {
        sequence: menus.pasteSequence
        enabled: menus.clipboardShortcutsEnabled && !menus.opened && menus.clipCanPaste
        autoRepeat: false
        onActivated: menus.pasteClipRequested()
    }

    TimelineTrackMenu {
        id: trackMenu
        theme: menus.theme
        store: menus.store
        lanes: menus.lanes
        selectedTrackShortcutsEnabled: menus.selectedTrackShortcutsEnabled
        selectedTrackHeader: menus.selectedTrackHeader
    }

    TimelineClipMenu {
        id: clipMenu
        theme: menus.theme
        store: menus.store
        selectedClipIds: menus.selectedClipIds
        clipSelected: menus.clipSelected
        clipLinkAction: menus.clipLinkAction
        clipCount: menus.clipCount
        linkSequence: menus.linkSequence
        deleteSequence: menus.deleteSequence
        backspaceSequence: menus.backspaceSequence
        linkShortcutText: menus.linkShortcutText
        deleteShortcutText: menus.deleteShortcutText
        clipCanSplit: menus.clipCanSplit
        splitSequence: menus.splitSequence
        splitShortcutText: menus.splitShortcutText
        clipCanDuplicate: menus.clipCanDuplicate
        duplicateSequence: menus.duplicateSequence
        duplicateShortcutText: menus.duplicateShortcutText
        clipCanCopy: menus.clipCanCopy
        clipCanPaste: menus.clipCanPaste
        copySequence: menus.copySequence
        cutSequence: menus.cutSequence
        pasteSequence: menus.pasteSequence
        onDeleteClipRequested: menus.deleteClipRequested()
        onSplitClipRequested: menus.splitClipRequested()
        onDuplicateClipRequested: menus.duplicateClipRequested()
        onCopyClipRequested: cut => menus.copyClipRequested(cut)
        onPasteClipRequested: menus.pasteClipRequested()
        onToggleClipLinkRequested: menus.toggleClipLinkRequested()
    }
}
