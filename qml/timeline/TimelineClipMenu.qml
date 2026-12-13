pragma ComponentBehavior: Bound

import QtQuick
import "../components"

EditorMenu {
    id: clipMenu
    required property var store
    required property var selectedClipIds
    property string contextClipId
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
    property bool clipCanCopy
    property bool clipCanPaste
    required property int copySequence
    required property int cutSequence
    required property int pasteSequence
    signal deleteClipRequested()
    signal splitClipRequested()
    signal duplicateClipRequested()
    signal copyClipRequested(bool cut)
    signal pasteClipRequested()
    signal toggleClipLinkRequested()

    Shortcut {
        sequence: clipMenu.linkSequence
        enabled: clipMenu.visible && linkItem.enabled
        autoRepeat: false
        onActivated: clipMenu.toggleClipLinkRequested()
    }
    Shortcut {
        sequence: clipMenu.splitSequence
        enabled: clipMenu.visible && clipMenu.clipCanSplit
        autoRepeat: false
        onActivated: clipMenu.splitClipRequested()
    }
    Shortcut {
        sequence: clipMenu.duplicateSequence
        enabled: clipMenu.visible && clipMenu.clipCanDuplicate
        autoRepeat: false
        onActivated: clipMenu.duplicateClipRequested()
    }
    Shortcut {
        sequences: [clipMenu.deleteSequence, clipMenu.backspaceSequence]
        enabled: clipMenu.visible && clipMenu.clipSelected
        autoRepeat: false
        onActivated: clipMenu.deleteClipRequested()
    }
    Shortcut {
        id: copyShortcut
        sequence: clipMenu.copySequence
        enabled: clipMenu.visible && copyItem.enabled
        autoRepeat: false
        onActivated: clipMenu.copyClipRequested(false)
    }
    Shortcut {
        id: cutShortcut
        sequence: clipMenu.cutSequence
        enabled: clipMenu.visible && cutItem.enabled
        autoRepeat: false
        onActivated: clipMenu.copyClipRequested(true)
    }
    Shortcut {
        id: pasteShortcut
        sequence: clipMenu.pasteSequence
        enabled: clipMenu.visible && pasteItem.enabled
        autoRepeat: false
        onActivated: clipMenu.pasteClipRequested()
    }
    EditorMenu.Command {
        id: linkItem
        symbol: clipMenu.clipLinkAction === "link" ? "link" : "link_off"
        objectName: clipMenu.clipLinkAction === "link" ? "linkClipMenuItem" : "unlinkClipMenuItem"
        text: clipMenu.clipLinkAction === "link" ? qsTrId("editor.timeline.link") : qsTrId("editor.timeline.unlink")
        shortcutText: clipMenu.linkShortcutText
        enabled: Boolean(clipMenu.clipLinkAction)
        onTriggered: clipMenu.toggleClipLinkRequested()
    }
    EditorMenu.Command {
        readonly property bool canBind: clipMenu.visible && Boolean(clipMenu.store.canBindSubtitles?.(clipMenu.selectedClipIds))
        objectName: canBind ? "bindSubtitlesMenuItem" : "unbindAllSubtitlesMenuItem"
        symbol: canBind ? "link" : "link_off"
        text: canBind ? qsTrId("editor.timeline.bindSubtitles") : qsTrId("editor.timeline.unbindAllSubtitles")
        enabled: canBind || (clipMenu.visible && Boolean(clipMenu.store.canUnbindSubtitles?.(clipMenu.contextClipId)))
        onTriggered: {
            if (canBind)
                clipMenu.store.bindSubtitles(clipMenu.selectedClipIds)
            else
                clipMenu.store.unbindSubtitles(clipMenu.contextClipId)
        }
    }
    EditorMenu.Command {
        objectName: "splitClipMenuItem"
        symbol: "call_split"
        text: qsTrId("editor.timeline.splitClip")
        shortcutText: clipMenu.splitShortcutText
        enabled: clipMenu.clipCanSplit
        onTriggered: clipMenu.splitClipRequested()
    }
    EditorMenu.Command {
        objectName: "duplicateClipMenuItem"
        symbol: "file_copy"
        text: qsTrId("editor.timeline.duplicateClip")
        shortcutText: clipMenu.duplicateShortcutText
        enabled: clipMenu.clipCanDuplicate
        onTriggered: clipMenu.duplicateClipRequested()
    }
    EditorMenu.Command {
        id: copyItem
        symbol: "content_copy"
        objectName: "copyClipMenuItem"
        text: qsTrId("editor.timeline.copyClip")
        shortcutText: copyShortcut.nativeText
        enabled: clipMenu.clipCanCopy
        onTriggered: clipMenu.copyClipRequested(false)
    }
    EditorMenu.Command {
        id: cutItem
        symbol: "content_cut"
        objectName: "cutClipMenuItem"
        text: qsTrId("editor.timeline.cutClip")
        shortcutText: cutShortcut.nativeText
        enabled: clipMenu.clipCanCopy && clipMenu.clipSelected
        onTriggered: clipMenu.copyClipRequested(true)
    }
    EditorMenu.Command {
        id: pasteItem
        symbol: "content_paste"
        objectName: "pasteClipMenuItem"
        text: qsTrId("editor.timeline.pasteClip")
        shortcutText: pasteShortcut.nativeText
        enabled: clipMenu.clipCanPaste
        onTriggered: clipMenu.pasteClipRequested()
    }
    EditorMenu.Command {
        objectName: "deleteClipMenuItem"
        symbol: "delete"
        destructive: true
        text: clipMenu.clipCount > 1 ? qsTrId("editor.timeline.deleteSelectedClips") : qsTrId("editor.timeline.deleteClip")
        shortcutText: clipMenu.deleteShortcutText
        enabled: clipMenu.clipSelected
        onTriggered: clipMenu.deleteClipRequested()
    }
}
