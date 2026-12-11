pragma ComponentBehavior: Bound

import QtQuick

Item {
    id: shortcuts

    required property var editor
    required property var timeline
    required property var programMonitor
    required property var mediaBin
    required property var subtitleEditor

    readonly property alias insert: insertShortcut
    readonly property alias split: splitShortcut
    readonly property alias duplicate: duplicateShortcut
    readonly property alias deleteClip: deleteShortcut
    readonly property alias backspace: backspaceShortcut
    readonly property alias link: linkShortcut

    Shortcut {
        sequence: "Space"
        enabled: shortcuts.editor.shortcutsAvailable
        autoRepeat: false
        onActivated: shortcuts.editor.preview.togglePlayback()
    }

    Shortcut {
        sequence: "Left"
        enabled: shortcuts.editor.seekShortcutsAvailable
        onActivated: shortcuts.programMonitor.seekRelative(-1)
    }

    Shortcut {
        sequence: "Right"
        enabled: shortcuts.editor.seekShortcutsAvailable
        onActivated: shortcuts.programMonitor.seekRelative(1)
    }

    Shortcut {
        sequence: "S"
        enabled: shortcuts.editor.shortcutsAvailable && !shortcuts.subtitleEditor.visible
        autoRepeat: false
        onActivated: shortcuts.timeline.snapEnabled = !shortcuts.timeline.snapEnabled
    }

    Shortcut {
        id: insertShortcut
        sequences: ["Return", "Enter"]
        enabled: shortcuts.editor.videoWorkspace && shortcuts.editor.shortcutsAvailable && Boolean(shortcuts.mediaBin.selectedAsset)
        autoRepeat: false
        onActivated: shortcuts.mediaBin.insertAtPlayhead()
    }

    Shortcut {
        id: splitShortcut
        sequence: "Ctrl+K"
        enabled: shortcuts.editor.shortcutsAvailable && shortcuts.timeline.selectionEditable && typeof shortcuts.editor.store.splitClips === "function"
        autoRepeat: false
        onActivated: shortcuts.timeline.splitSelectedClips()
    }

    Shortcut {
        id: duplicateShortcut
        sequence: "Ctrl+D"
        enabled: shortcuts.editor.shortcutsAvailable && shortcuts.timeline.selectionEditable && typeof shortcuts.editor.store.duplicateClips === "function"
        autoRepeat: false
        onActivated: shortcuts.timeline.duplicateSelectedClips()
    }

    Shortcut {
        id: deleteShortcut
        sequence: "Delete"
        enabled: shortcuts.editor.shortcutsAvailable && shortcuts.timeline.selectionEditable
        autoRepeat: false
        onActivated: shortcuts.timeline.deleteSelectedClip()
    }

    Shortcut {
        id: backspaceShortcut
        sequence: "Backspace"
        enabled: deleteShortcut.enabled
        autoRepeat: false
        onActivated: shortcuts.timeline.deleteSelectedClip()
    }

    Shortcut {
        id: linkShortcut
        sequence: "U"
        enabled: shortcuts.editor.shortcutsAvailable && Boolean(shortcuts.timeline.clipLinkAction)
        autoRepeat: false
        onActivated: shortcuts.timeline.toggleClipLink()
    }
}
