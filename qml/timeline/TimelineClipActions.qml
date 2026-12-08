pragma ComponentBehavior: Bound

import QtQuick
QtObject {
    required property var store
    required property var preview
    required property TimelineSelection selection
    required property TimelineContextMenus contextMenus
    property var clipClipboard: null
    /** Cuts the selected clips at the current playhead in one history operation. */
    function splitSelectedClips() {
        contextMenus.closeClip()
        store.splitClips(selection.clipIds, Math.round(preview.positionUs))
    }

    /** Copies the selected clips to the playhead and selects the copies. */
    function duplicateSelectedClips() {
        contextMenus.closeClip()
        const copies = Array.from(store.duplicateClips(selection.clipIds, Math.round(preview.positionUs)))
        if (copies.length)
            selection.explicitIds = copies
    }

    /**
     * Captures the selected clips and optionally removes them in one history operation.
     * @param {boolean} cut Whether to remove the originals after capturing them.
     */
    function copySelectedClips(cut) {
        contextMenus.closeClip()
        const snapshot = store.copyClips(selection.clipIds)
        if (!snapshot.projectId || (cut && !store.removeClips(selection.clipIds)))
            return
        clipClipboard = snapshot
        if (cut)
            selection.clear()
    }

    /** Inserts the captured clips at the playhead and selects the new occurrences. */
    function pasteClipsAtPlayhead() {
        contextMenus.closeClip()
        const copies = Array.from(store.pasteClips(clipClipboard, Math.round(preview.positionUs)))
        if (copies.length)
            selection.explicitIds = copies
    }

    /** Deletes selected clips, including linked members. */
    function deleteSelectedClip() {
        contextMenus.closeClip()
        selection.remove()
    }

    /** Links or unlinks the selection with one command. */
    function toggleClipLink() {
        contextMenus.closeClip()
        selection.toggleLink()
    }
}
