pragma ComponentBehavior: Bound

import QtQuick

TimelineContextMenus {
    id: menus
    required property var view
    required property TimelineSelection selection
    required property TimelineClipActions actions

    theme: menus.view.theme
    store: menus.view.store
    selectedClipIds: menus.selection.clipIds
    lanes: menus.view.lanes
    clipSelected: menus.view.selectionEditable
    clipLinkAction: menus.view.clipLinkAction
    clipCount: Object.keys(menus.selection.selectedById).length
    clipCanSplit: menus.clipOpened && Boolean(menus.view.store.canSplitClips?.(menus.selection.clipIds,
        Math.round(menus.view.preview.positionUs)))
    splitSequence: menus.view.splitSequence
    splitShortcutText: menus.view.splitShortcutText
    onSplitClipRequested: menus.actions.splitSelectedClips()
    clipCanDuplicate: menus.view.selectionEditable && typeof menus.view.store.duplicateClips === "function"
    duplicateSequence: menus.view.duplicateSequence
    duplicateShortcutText: menus.view.duplicateShortcutText
    onDuplicateClipRequested: menus.actions.duplicateSelectedClips()
    clipboardShortcutsEnabled: menus.view.clipboardShortcutsEnabled
    clipCanCopy: menus.view.hasClipSelection && typeof menus.view.store.copyClips === "function"
    clipCanPaste: Boolean(menus.view.clipClipboard) && typeof menus.view.store.pasteClips === "function"
    onCopyClipRequested: cut => menus.actions.copySelectedClips(cut)
    onPasteClipRequested: menus.actions.pasteClipsAtPlayhead()
    linkSequence: menus.view.linkSequence
    deleteSequence: menus.view.deleteSequence
    backspaceSequence: menus.view.backspaceSequence
    linkShortcutText: menus.view.linkShortcutText
    deleteShortcutText: menus.view.deleteShortcutText
    onDeleteClipRequested: menus.actions.deleteSelectedClip()
    onToggleClipLinkRequested: menus.actions.toggleClipLink()
    selectedTrackHeader: menus.view.timeline?.selectedTrackHeader
    selectedTrackShortcutsEnabled: menus.view.visible && menus.view.navigationShortcutsEnabled
        && !menus.view.contextMenuOpen && Boolean(menus.selection.selectedTrack)
        && !(menus.Window.activeFocusItem instanceof TextInput) && !(menus.Window.activeFocusItem instanceof TextEdit)
    Shortcut {
        sequence: menus.deleteSequence
        enabled: menus.selectedTrackShortcutsEnabled && !menus.selection.selectedTrack?.locked && !menus.selection.selectedTrack?.quran
        autoRepeat: false
        onActivated: menus.selection.remove()
    }
}
